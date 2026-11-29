const RegionSelection = (set, get) => {

  // Function to set the selected region and clear previous selections
  const setNewSelected = (selected) => {
    get().clearSelected()
    set({ regionSnapshots: [], selected: selected, preventDerivation: true })
  }

  // Function to clear the selected region and reset state
  const clearSelected = (callback) => {
    set({ 
      selected: null,
      region: null, 
      selectedNarration: null,
      subpaths: null, 
      subpathCollection: [], 
      narrationCollection: [], 
      narrationPreview: null,
      slicedNarrationPreview: null,
      loadingRegionCSNS: false,
      loadingSelectedCSN: false,
      fullNarration: null,
      loadingFullNarration: false,
      selectedGenesetMembership: [],
      query: "",
      showQuery: false,
      summaryLoading: false,
      request_id: null,
      regionSummary: "",
      currentPreferred: null,
      powerData: null,
    }, false, { type: 'selected/clear' });

    // Execute the callback function if provided
    if (callback && typeof callback === 'function') {
      callback();
    }
  }

  return {
    selected: null,
    setSelected: (selected) => setNewSelected(selected),
    region: null,
    setRegion: (region) => set({ region: region }),
    clearSelected,
  }
}

export default RegionSelection;