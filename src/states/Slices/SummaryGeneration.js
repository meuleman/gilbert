import { showKbOrder, showKb } from '../../lib/display'
import { fetchSummaryFromQuery, submitSummaryFeedback } from '../../lib/apiService';

const SummaryGeneration = (set, get) => {

  // generate query from narration for summary
  const generateQueryFromNarration = (narration) => {
    let order = Math.max(...narration.path.map(d => d.order))
    let scale = showKb(4 ** (14 - order)).join("") + " SCALE"
    
    let fields = narration.path.filter(d => {
      if(d.layer?.datasetName?.indexOf("occ") > -1) {
        return d.field?.value > 0.75
      } else if(d.layer?.datasetName?.indexOf("gwas") > -1 || d.layer?.datasetName?.indexOf("ukbb_94") > -1) {
        return true
      } else {
        // return d.field?.value > 2
        return d.field?.value > 0.25
      }
    })
    .sort((a,b) => b.field?.value - a.field?.value)
    .map(d => {
      // Determine the data type based on layer name
      let prefix = ""
      if (d.layer?.datasetName?.toLowerCase().includes("tf_")) {
        prefix = "MOTIF"
      } else if (d.layer?.datasetName?.toLowerCase().includes("dhs_")) {
        prefix = "DHS"
      } else if (d.layer?.datasetName?.toLowerCase().includes("cs_")) {
        prefix = "CS"
      } else if (d.layer?.datasetName?.toLowerCase().includes("repeat")) {
        prefix = "REPEAT"
      } else if (d.layer?.datasetName?.toLowerCase().includes("ukbb")) {
        prefix = "GWAS"
      }
      let enrocc = ""
      if(d.layer?.datasetName?.toLowerCase().includes("enr")) {
        enrocc = "domain"
      } else if(d.layer?.datasetName?.toLowerCase().includes("occ")) {
        enrocc = "occurrence"
      }
      
      // Format with resolution if available
      const resolution = `@ ${showKbOrder(d.order)}`.replace(",", "")
      return `${d.field?.field} ${prefix} ${enrocc} ${resolution}`
    })

    // keep only genes that have a real name (entries without one used to be sent as "GENE_OVL None")
    const validGenes = (narration.genes || []).filter(d => typeof d.name === "string" && d.name.trim() !== "" && !["none", "null", "undefined", "nan"].includes(d.name.trim().toLowerCase()))
    let genes = validGenes.map(d => d.in_gene ? `GENE_OVL ${d.name}` : `GENE_ADJ ${d.name}`)
    let geneNames = validGenes.map(d => d.name)
    // // Sort genesets by p-value (region set p-values) and take top 3
    // let filteredGenesets = narration.genesets?.filter(d => d.p).sort((a,b) => a.p - b.p)?.slice(0, 3)
    // // If no genesets with p-values, take first 3 genesets
    // let genesets = (filteredGenesets?.length > 0 ? filteredGenesets : narration.genesets?.slice(0, 3))
    //   ?.map(d => {
    //     const term = d.geneset.split('_').slice(1).join(' ')
    //     return `GO ${term.toUpperCase()}`
    //   })
    // if(!fields.length && !genesets.length && !genes.length) return null;

    // Sort genesets by p-value (region set p-values)
    let filteredGenesets = narration.genesets?.filter(d => d.p).sort((a,b) => a.p - b.p)
    // If no genesets with p-values (ie no region set), use all
    let genesets = (filteredGenesets?.length > 0 ? filteredGenesets : narration.genesets)
      ?.map(d => {
        const term = d.geneset.split('_').slice(1).join(' ')
        // only relevant genes are included as tags for the genesets
        const termGenes = d.genes.filter(g => geneNames.includes(g))
        return `GO ${term.toUpperCase()} (${termGenes.join(", ")})`
      })
    if(!fields.length && !genesets.length && !genes.length) return null;

    // Combine all parts with semicolons
    let query = [scale, ...fields, ...genes, ...(genesets || [])].join("; ")

    return query
  }

  // generates a summary for the selected region
  const generateSummaryFromQuery = () => {
    const { query } = get()
    return fetchSummaryFromQuery(query);
  }

  const feedback = (feedbackData) => {
    const { request_id } = get()
    submitSummaryFeedback(request_id, feedbackData)
      .then(data => {
        console.log("feedback", data);
      });
  };

  return {
    query: "",
    setQuery: (query) => set({ query }),
    showQuery: false,
    setShowQuery: (show) => set({ showQuery: show }),
    summaryLoading: false,
    setSummaryLoading: (loading) => set({ summaryLoading: loading }),
    request_id: null,
    setRequest_id: (id) => set({ request_id: id }),
    regionSummary: "",
    setRegionSummary: (regionSummary) => set({ regionSummary }),
    generateQueryFromNarration,
    generateSummaryFromQuery,
    feedback,
  }
}

export default SummaryGeneration;