import { showFloat, showPosition } from "../../lib/display";

export default function Badge(region, layer) {
  // let field = layer.fieldChoice(region)
  let data = region.data || {}
  const isSexChrom = region.chromosome === "chrX" || region.chromosome === "chrY"
  const isMhc = region.chromosome === "chr6" && region.start >= 25000000 && region.start <= 36000000

  return (
    <div style={{display: 'flex', flexDirection: 'column'}}>
      <span style={{color: data.protein_function ? "black" : "gray"}}>
        Protein Function: <span style={{color: layer.fieldColor("Protein Function")}}>{data.protein_function ? "⏺" : ""}</span> {isSexChrom ? "N/A (autosomes only)" : showFloat(data.protein_function || 0)}
      </span>
      <span style={{color: data.clinvar_sig ? "black" : "gray"}}>
        ClinVar Sig: <span style={{color: layer.fieldColor("ClinVar Sig")}}>{data.clinvar_sig ? "⏺" : ""}</span> {isSexChrom ? "N/A (autosomes only)" : showFloat(data.clinvar_sig || 0)}
      </span>
      <span style={{color: data.apc_conservation_v2 ? "black" : "gray"}}>
        Conservation: <span style={{color: layer.fieldColor("Conservation")}}>{data.apc_conservation_v2 ? "⏺" : ""}</span> {isSexChrom ? "N/A (autosomes only)" : showFloat(data.apc_conservation_v2 || 0)}
      </span>
      <span style={{color: data.max_value ? "black" : "gray"}}>
        GWAS: <span style={{color: layer.fieldColor("GWAS")}}>{data.max_value ? "⏺" : ""}</span> {isSexChrom ? "N/A (autosomes only)" : isMhc ? "N/A (MHC excluded)" : showFloat(data.max_value || 0)}
      </span>
      <span>{data.nucleotide}</span>
      {showPosition(region)}
    </div>
  )
}


