export function getRegionSelectionKey(region) {
  if (!region || !region.chromosome || region.order == null || region.i == null) {
    return null
  }
  return `${region.chromosome}:${region.order}:${region.i}`
}

export function getOrder14CoverageFlags(region) {
  const chromosome = region?.chromosome
  const pos = Number.isFinite(region?.start) ? region.start : region?.i
  const isSexChrom = chromosome === 'chrX' || chromosome === 'chrY'
  // Finucane UKBB fine-mapping excludes MHC as half-open [25 Mb, 36 Mb) on chr6
  const isMhc = chromosome === 'chr6' && pos >= 25000000 && pos < 36000000
  return { isSexChrom, isMhc }
}

export function findLayerDataEntry(layersData, datasetNames) {
  if (!Array.isArray(layersData)) return null
  for (const name of datasetNames) {
    const match = layersData.find((d) => d?.layer?.datasetName === name)
    if (match) return match
  }
  return null
}

function findSelectedPoint(layerEntry, region) {
  const rows = layerEntry?.data
  if (!Array.isArray(rows) || !rows.length) return null
  if (region && region.chromosome != null && region.i != null) {
    return (
      rows.find((p) => p?.chromosome === region.chromosome && p?.i === region.i) ||
      null
    )
  }
  return rows[1] || null
}

function resolveEntryStatus(layerEntry, point, region) {
  const chrom = region?.chromosome
  const statusByChrom = layerEntry?.layerStatusByChrom
  const chromStatus =
    chrom && statusByChrom && Object.prototype.hasOwnProperty.call(statusByChrom, chrom)
      ? statusByChrom[chrom]
      : null

  if (point) {
    return point._status || chromStatus || 'ok'
  }
  if (chromStatus && chromStatus !== 'ok') {
    return chromStatus
  }
  return 'unavailable'
}

export function resolveOrder14Channel(layersData, datasetNames, region) {
  if (!Array.isArray(layersData)) {
    return { entry: null, point: null, status: 'unavailable' }
  }

  const candidates = []
  for (const name of datasetNames) {
    const entry = layersData.find((d) => d?.layer?.datasetName === name)
    if (!entry) continue
    const point = findSelectedPoint(entry, region)
    const status = resolveEntryStatus(entry, point, region)
    candidates.push({ entry, point, status })
  }

  if (!candidates.length) {
    return { entry: null, point: null, status: 'unavailable' }
  }

  const ok = candidates.find((c) => c.status === 'ok' && c.point)
  if (ok) return ok
  const failed = candidates.find((c) => c.status === 'failed')
  if (failed) return failed
  const clipped = candidates.find((c) => c.status === 'clipped')
  if (clipped) return clipped
  return candidates[0]
}

export function resolveOrder14ChannelState(
  value,
  channelStatus,
  { isSexChrom = false, isMhcExcluded = false } = {}
) {
  const hasNumeric = typeof value === 'number' && Number.isFinite(value)
  const effectiveStatus = channelStatus || (hasNumeric ? 'ok' : 'unavailable')

  if (effectiveStatus === 'failed') {
    return { status: 'failed', text: 'Load error', active: false, isError: true }
  }
  if (isSexChrom && !(effectiveStatus === 'ok' && hasNumeric && value > 0)) {
    return { status: 'excluded', text: 'N/A (autosomes only)', active: false, isError: false }
  }
  if (isMhcExcluded && !(effectiveStatus === 'ok' && hasNumeric && value > 0)) {
    return { status: 'excluded', text: 'N/A (MHC excluded)', active: false, isError: false }
  }
  if (effectiveStatus === 'clipped') {
    return { status: 'clipped', text: 'N/A (chrom end)', active: false, isError: false }
  }
  if (effectiveStatus === 'unavailable') {
    return { status: 'unavailable', text: 'Unavailable', active: false, isError: false }
  }
  if (effectiveStatus === 'ok' && hasNumeric) {
    return { status: 'ok', text: null, value, active: value > 0, isError: false }
  }
  return { status: 'unavailable', text: 'Unavailable', active: false, isError: false }
}

function maxNumericValue(dataObj) {
  if (!dataObj || typeof dataObj !== 'object') return undefined
  let best = undefined
  for (const val of Object.values(dataObj)) {
    if (typeof val === 'number' && Number.isFinite(val)) {
      best = best === undefined ? val : Math.max(best, val)
    }
  }
  return best
}

function toOrder14Variant(channel, { isSexChrom = false, isMhcExcluded = false } = {}) {
  if (!channel || channel.status !== 'ok' || !channel.point || !channel.entry) {
    return null
  }
  const value = channel.point?.field?.value
  const numericValue = typeof value === 'number' && Number.isFinite(value) ? value : 0
  if ((isSexChrom || isMhcExcluded) && !(numericValue > 0)) {
    return null
  }
  return {
    ...channel.point,
    topField: channel.point.field,
    layer: channel.entry.layer,
  }
}

export function selectOrder14CsnVariants(layersData, region) {
  const { isSexChrom, isMhc } = getOrder14CoverageFlags(region)
  const categorical = resolveOrder14Channel(
    layersData,
    ['variants_favor_categorical_rank', 'variants_favor_categorical'],
    region
  )
  const apc = resolveOrder14Channel(
    layersData,
    ['variants_favor_apc_rank', 'variants_favor_apc'],
    region
  )
  const gwas = resolveOrder14Channel(
    layersData,
    ['ukbb_94_traits', 'variants_gwas_rank', 'variants_gwas'],
    region
  )

  return [
    toOrder14Variant(categorical, { isSexChrom }),
    toOrder14Variant(apc, { isSexChrom }),
    toOrder14Variant(gwas, { isSexChrom, isMhcExcluded: isMhc }),
  ].filter(Boolean)
}

export function selectOrder14DetailData(layersData, region) {
  if (!Array.isArray(layersData) || !layersData.length) {
    return null
  }
  const coverage = getOrder14CoverageFlags(region)
  const nucleotide = resolveOrder14Channel(layersData, ['nucleotides'], region)
  const categorical = resolveOrder14Channel(
    layersData,
    ['variants_favor_categorical', 'variants_favor_categorical_rank'],
    region
  )
  const apc = resolveOrder14Channel(
    layersData,
    ['variants_favor_apc', 'variants_favor_apc_rank'],
    region
  )
  const gwas = resolveOrder14Channel(
    layersData,
    ['ukbb_94_traits', 'variants_gwas', 'variants_gwas_rank'],
    region
  )

  return {
    selectionKey: getRegionSelectionKey(region),
    coverage,
    nucleotide,
    categorical: {
      ...categorical,
      sectionState: resolveOrder14ChannelState(
        maxNumericValue(categorical.point?.data),
        categorical.status,
        { isSexChrom: coverage.isSexChrom }
      ),
    },
    apc: {
      ...apc,
      sectionState: resolveOrder14ChannelState(
        maxNumericValue(apc.point?.data),
        apc.status,
        { isSexChrom: coverage.isSexChrom }
      ),
    },
    gwas: {
      ...gwas,
      sectionState: resolveOrder14ChannelState(
        gwas.point?.data?.max_value,
        gwas.status,
        { isSexChrom: coverage.isSexChrom, isMhcExcluded: coverage.isMhc }
      ),
    },
  }
}
