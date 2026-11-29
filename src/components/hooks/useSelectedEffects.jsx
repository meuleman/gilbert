import { useEffect, useMemo, useContext, useRef } from 'react';
import SelectedStatesStore from '../../states/SelectedStates';
import RegionsContext from '../../components/Regions/RegionsContext';
import { useZoom } from '../../contexts/ZoomContext';

/**
 * Custom hook to handle narration-to-summary pipeline
 * Automatically handles query generation and summary updates
 */
function useSelectedEffects() {
  const { 
    selected,
    selectedNarration,
    query,
    setQuery,
    setRegionSummary,
    generateQuery,
    generateSummary,
    collectPathsForSelected,
    determineFactorExclusion,
    addCurrentStateToSnapshots,
    regionSummary,
    subpaths, 
    powerData,
  } = SelectedStatesStore();

  const {
    activeSet,
    activeGenesetEnrichment,
    activeFilters
  } = useContext(RegionsContext)

  const { setSelectedOrderRaw } = useZoom();

  const selectedRef = useRef(null);
  useEffect(() => {
    selectedRef.current = selected;
    if(selected) {
      addCurrentStateToSnapshots();
      setSelectedOrderRaw(selected ? selected.order + 0.5 : 4.5);
    }
  }, [ selected ]);

  // Create a mapping from geneset to its score for quick lookup
  const genesetScoreMapping = useMemo(() => {
    return activeGenesetEnrichment
      ? activeGenesetEnrichment.reduce((acc, g) => {
          acc[g.geneset] = g.p;
          return acc;
        }, {})
      : {};
  }, [activeGenesetEnrichment]);

  useEffect(() => {
    if(selected && !(selectedNarration)) {
      collectPathsForSelected(selected, genesetScoreMapping, determineFactorExclusion, activeSet, activeFilters)
    }
  }, [selected, subpaths, selectedNarration])

  // Generate query when narration changes
  useEffect(() => {
    // don't collect again if we are already have the summary
    if (selectedNarration && !regionSummary) {
      generateQuery(selectedRef.current, selectedNarration);
    }
  }, [selectedNarration, selectedNarration?.genesets, generateQuery, regionSummary]);

  // Generate summary when query changes. Each query is requested at most once per selected region:
  // a failed request leaves regionSummary empty, and without this guard that state change would
  // re-trigger the effect and re-send the request in a loop (hammering the API while it is failing).
  const attemptedQueryRef = useRef(null);
  useEffect(() => { attemptedQueryRef.current = null; }, [selected]);
  useEffect(() => {
    if (!!query && !regionSummary && attemptedQueryRef.current !== query) {
      attemptedQueryRef.current = query;
      generateSummary(selectedRef.current);
    }
  }, [query, generateSummary, regionSummary]);
}

export default useSelectedEffects;