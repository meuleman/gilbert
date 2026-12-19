export function findLayerDataEntry(layersData, datasetNames) {
  if (!Array.isArray(layersData)) return null
  for (const name of datasetNames) {
    const match = layersData.find((d) => d?.layer?.datasetName === name)
    if (match) return match
  }
  return null
}

function toOrder14Variant(layerEntry) {
  const point = layerEntry?.data?.[1]
  if (!point) return null
  return {
    ...point,
    topField: point.field,
    layer: layerEntry.layer,
  }
}

export function selectOrder14CsnVariants(layersData) {
  const categorical = findLayerDataEntry(layersData, [
    'variants_favor_categorical_rank',
    'variants_favor_categorical',
  ])
  const apc = findLayerDataEntry(layersData, [
    'variants_favor_apc_rank',
    'variants_favor_apc',
  ])
  const gwas = findLayerDataEntry(layersData, [
    'ukbb_94_traits',
    'variants_gwas_rank',
    'variants_gwas',
  ])

  return [categorical, apc, gwas].map(toOrder14Variant).filter(Boolean)
}

export function selectOrder14DetailData(layersData) {
  const n = findLayerDataEntry(layersData, ['nucleotides'])
  const c = findLayerDataEntry(layersData, [
    'variants_favor_categorical',
    'variants_favor_categorical_rank',
  ])
  const apc = findLayerDataEntry(layersData, [
    'variants_favor_apc',
    'variants_favor_apc_rank',
  ])
  const gwas = findLayerDataEntry(layersData, [
    'ukbb_94_traits',
    'variants_gwas',
    'variants_gwas_rank',
  ])

  if (!n?.data?.[1] || !c?.data?.[1] || !apc?.data?.[1] || !gwas?.data?.[1]) {
    return null
  }

  return {
    ndata: n.data[1],
    n,
    cdata: c.data[1],
    c,
    apcdata: apc.data[1],
    apc,
    gwasdata: gwas.data[1],
    gwas,
  }
}
