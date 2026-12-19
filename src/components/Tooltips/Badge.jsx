import { showFloat, showPosition } from "../../lib/display";

function resolveFieldState(value, sublayerStatus, { isSexChrom = false, isMhcExcluded = false } = {}) {
  const hasNumeric = typeof value === "number" && Number.isFinite(value)
  const effectiveStatus = sublayerStatus || (hasNumeric ? "ok" : "unavailable")

  if (effectiveStatus === "failed") {
    return { text: "Load error", active: false, isError: true }
  }
  if (isSexChrom && !(effectiveStatus === "ok" && hasNumeric && value > 0)) {
    return { text: "N/A (autosomes only)", active: false, isError: false }
  }
  if (isMhcExcluded && !(effectiveStatus === "ok" && hasNumeric && value > 0)) {
    return { text: "N/A (MHC excluded)", active: false, isError: false }
  }
  if (effectiveStatus === "clipped") {
    return { text: "N/A (chrom end)", active: false, isError: false }
  }
  if (effectiveStatus === "unavailable") {
    return { text: "Unavailable", active: false, isError: false }
  }
  if (effectiveStatus === "ok" && hasNumeric) {
    return { text: showFloat(value), active: value > 0, isError: false }
  }
  return { text: "Unavailable", active: false, isError: false }
}

export default function Badge(region, layer, options) {
  const data = region?.data || {}
  const status = data._layerStatus || {}
  const pos = Number.isFinite(region?.start) ? region.start : region?.i
  const isSexChrom = region?.chromosome === "chrX" || region?.chromosome === "chrY"
  // Finucane UKBB fine-mapping excludes MHC as half-open [25 Mb, 36 Mb) on chr6
  const isMhc = region?.chromosome === "chr6" && pos >= 25000000 && pos < 36000000
  const showCoords =
    typeof options === "object" && options !== null && "showCoordinates" in options
      ? options.showCoordinates
      : true

  const rows = [
    {
      label: "Protein Function",
      state: resolveFieldState(data.protein_function, status.favor_categorical, { isSexChrom }),
    },
    {
      label: "ClinVar Sig",
      state: resolveFieldState(data.clinvar_sig, status.favor_categorical, { isSexChrom }),
    },
    {
      label: "Conservation",
      state: resolveFieldState(data.conservation ?? data.apc_conservation_v2, status.favor_apc, { isSexChrom }),
    },
    {
      label: "GWAS",
      state: resolveFieldState(data.gwas ?? data.max_value, status.ukbb_94, { isSexChrom, isMhcExcluded: isMhc }),
    },
  ]

  return (
    <div style={{ display: 'flex', flexDirection: 'column' }}>
      {rows.map(({ label, state }) => (
        <span
          key={label}
          style={{ color: state.isError ? "#b45309" : state.active ? "black" : "gray" }}
        >
          {label}:{" "}
          <span style={{ color: layer?.fieldColor?.(label) }}>
            {state.active ? "⏺" : ""}
          </span>{" "}
          {state.text}
        </span>
      ))}
      {data.nucleotide ? <span>{data.nucleotide}</span> : null}
      {showCoords ? showPosition(region) : null}
    </div>
  )
}
