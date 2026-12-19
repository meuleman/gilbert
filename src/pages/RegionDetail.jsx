import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useParams, useLocation, useNavigate, Link } from 'react-router-dom';
import { range, max } from 'd3-array';
import { ZoomProvider, useZoom } from '../contexts/ZoomContext';

import { showFloat, showPosition, showKb } from '../lib/display';
import { urlify, jsonify, parsePosition, fromPosition, sameHilbertRegion } from '../lib/regions';
import { getGenesInCell, getGenesOverCell } from '../lib/Genes'
import { HilbertChromosome, hilbertPosToOrder } from "../lib/HilbertChromosome" 
import { calculateCrossScaleNarrationInWorker, walkTree, findUniquePaths } from '../lib/csn';
import Data from '../lib/data';

import { csnLayerList, csnLayers, variantLayers, countLayers } from '../layers'
import NucleotideBadges from '../layers/order_14'
import {
  getRegionSelectionKey,
  resolveOrder14ChannelState,
  selectOrder14CsnVariants,
  selectOrder14DetailData,
} from '../lib/order14Detail'

import LogoNav from '../components/LogoNav';
import CSNSentence from '../components/Narration/Sentence'
import RegionThumb from '../components/RegionThumb';
import RegionStrip from '../components/RegionStrip';
import Sankey from '../components/Narration/Sankey';
import CSNLine from '../components/Narration/Line';
import Summary from '../components/Narration/Summary';
import Power from '../components/Narration/Power';

import './RegionDetail.css';

const decoder = new TextDecoder('ascii');

const RegionDetailContent = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const queryParams = useMemo(() => new URLSearchParams(location.search), [location]);
  const region = useMemo(() => {return jsonify(queryParams.get('region'))}, [queryParams]);
  useEffect(() => { document.title = `Gilbert | Region Detail: ${region.chromosome}:${region.start}` }, [region]);
  const fetchData = useMemo(() => Data({debug: false}).fetchData, []);
  
  // Get access to zoom context
  const { setSelectedOrder } = useZoom();

  const [inside, setInside] = useState([]);
  const [outside, setOutside] = useState([]);
  const [ranges, setRanges] = useState([]);
    
  // sim search related state
  const [similarBy, setSimilarBy] = useState('dhs')
  const selectionKey = useMemo(() => getRegionSelectionKey(region), [region])
  const [layersState, setLayersState] = useState({ selectionKey: null, layers: [] })
  const layersData = useMemo(
    () => (layersState.selectionKey === selectionKey ? layersState.layers : []),
    [layersState, selectionKey]
  )
  const [retryCount, setRetryCount] = useState(0)
  useEffect(() => {
    const onPopState = () => {
      if (window.location.pathname === location.pathname && window.location.search === location.search) {
        setRetryCount((c) => c + 1);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [location.pathname, location.search])
  const [csn14PathState, setCsn14PathState] = useState({ selectionKey: null, path: null })
  const [crossScaleNarration, setCrossScaleNarration] = useState(null)
  const [crossScaleNarrationUnique, setCrossScaleNarrationUnique] = useState(null)
  const [crossScaleNarrationUnfiltered, setCrossScaleNarrationUnfiltered] = useState([])
  const [crossScaleNarrationFiltered, setCrossScaleNarrationFiltered] = useState([])
  const [crossScaleNarrationIndex, setCrossScaleNarrationIndex] = useState(0)
  const [csnMethod, setCsnMethod] = useState('sum')
  const [csnSlice, setCsnSlice] = useState(20)
  const [selectedCSNIndex, setSelectedCSNIndex] = useState(-1)
  const [hoveredCSNIndex, setHoveredCSNIndex] = useState(-1)
  useEffect(() => {
    if(selectedCSNIndex >= 0) {
      setCrossScaleNarrationIndex(selectedCSNIndex)
    } else if(hoveredCSNIndex >= 0) {
      // setCrossScaleNarrationIndex(hoveredCSNIndex)
    }
  }, [selectedCSNIndex, hoveredCSNIndex])

  // can also make this an input parameter
  const enrThreshold = 0
  
  const [stripsWidth, setStripsWidth] = useState(0);
  useEffect(() => {
    const handleResize = () => {
      // const stripsElement = document.querySelector('#strips');
      const stripsElement = document.querySelector('.region-detail');
      if(stripsElement) {
      const { height, width } = stripsElement.getBoundingClientRect()
      // console.log("width", stripsElement.offsetWidth, stripsElement.width)
      setStripsWidth(width)
      }
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);


  const layersRequestIdRef = useRef(0);
  const csnWorkerRequestIdRef = useRef(0);
  const csn14RequestIdRef = useRef(0);

  useEffect(() => {
    if (!region) return;
    let cancelled = false;
    const requestId = ++layersRequestIdRef.current;
    const workerRequestId = ++csnWorkerRequestIdRef.current;

    console.log("region", region);
    setLayersState({ selectionKey, layers: [] });
    setInside(getGenesInCell(region, region.order));
    setOutside(getGenesOverCell(region, region.order));
    // grab the ranges before and after this region
    const hilbert = new HilbertChromosome(region.order);
    const rs = hilbert.fromRange(region.chromosome, region.i - 1, region.i + 1);
    setRanges(rs);

    // Update selected zoom order based on region
    if (region.order) {
      setSelectedOrder(region.order);
    }

    // fetch data for each layer (include raw order-14 badge layers for detail view)
    const orderMatchingLayers = csnLayerList.filter(d => d.orders[0] <= region.order && d.orders[1] >= region.order);
    const candidateLayers = region.order == 14
      ? [...NucleotideBadges.layers, ...orderMatchingLayers]
      : orderMatchingLayers;
    const seenDatasetNames = new Set();
    const matchingLayers = candidateLayers.filter(l => {
      if (!l || seenDatasetNames.has(l.datasetName)) return false;
      seenDatasetNames.add(l.datasetName);
      return true;
    });

    const safeFetchLayer = (layer) =>
      fetchData(layer, region.order, rs).catch((error) => {
        console.error(`Error fetching layer ${layer.datasetName}:`, error);
        const empty = [];
        empty.order = region.order;
        empty.metas = [];
        empty.layerStatusByChrom = { [region.chromosome]: 'failed' };
        return empty;
      });

    const layersDataResult = Promise.all(matchingLayers.map((layer) => {
      if (layer.layers) {
        return Promise.all(layer.layers.map(l => safeFetchLayer(l)));
      }
      return safeFetchLayer(layer);
    }));

    layersDataResult.then((response) => {
      if (cancelled || layersRequestIdRef.current !== requestId) return;
      setLayersState({
        selectionKey,
        layers: response.map((d, i) => {
          const layer = matchingLayers[i];
          if (layer.layers) {
            d = layer.combiner(d);
          }
          const rows = Array.isArray(d) ? d : [];
          let data = rows.map(r => {
            const field = layer.fieldChoice(r);
            return {
              ...r,
              field: field,
              color: layer.fieldColor(field.field)
            };
          });
          return {
            layer,
            data,
            meta: d?.metas ? d.metas[0] : {},
            order: d?.order ?? region.order,
            layerStatusByChrom: d?.layerStatusByChrom || null,
          };
        }),
      });
    });

    if (region.order < 14) {
      setCrossScaleNarration(null);
      setCrossScaleNarrationUnique(null);
      setCsn({});
      calculateCrossScaleNarrationInWorker(rs[1] || rs[0], csnMethod, enrThreshold, csnLayers, variantLayers, countLayers).then(crossScaleResponse => {
        if (cancelled || csnWorkerRequestIdRef.current !== workerRequestId) return;
        setCrossScaleNarration(crossScaleResponse);
        console.log("CSN", crossScaleResponse);
        let uniques = findUniquePaths(crossScaleResponse.paths);
        setCrossScaleNarrationUnique(uniques);
        setMaxUniquePaths(uniques.uniquePaths.length);
      });
    }

    return () => {
      cancelled = true;
    };
  }, [region, selectionKey, fetchData, csnMethod, setSelectedOrder, retryCount]);

  // We have special logic for making a "CSN" path from order 14
  // it's mostly about finding the highest factor for every region "above" the order 14 region
  // then we grab the layerdata at order 14 and add the variants
  useEffect(() => {
    if (!region || region.order != 14) {
      setCsn14PathState({ selectionKey: null, path: null });
      return;
    }
    let cancelled = false;
    const requestId = ++csn14RequestIdRef.current;
    setCsn14PathState({ selectionKey, path: null });

    // we calculate the path up from the basepair and fetch each corresponding data
    const orders = range(14, 3, -1).map(o => {
      const hilbert = new HilbertChromosome(o);
      const rs = hilbert.fromRegion(region.chromosome, region.start, region.end - 1)[0];
      return rs;
    });
    const topFieldsAllLayers = Promise.all(orders.slice(1).map(orderRegion => {
      return Promise.all(csnLayers.map((layer) => {
        return fetchData(layer, orderRegion.order, [orderRegion])
          .then((response) => {
            const topFields = response.map(d => {
              let topField = layer.fieldChoice(d);
              d.layer = layer;
              d.topField = topField;
              return d;
            });
            return topFields[0];
          })
          .catch((error) => {
            console.error(`Error fetching CSN data: ${error}`);
            return null;
          });
      }));
    }));
    topFieldsAllLayers.then((response) => {
      if (cancelled || csn14RequestIdRef.current !== requestId) return;
      const topFieldsByOrder = response.map((d, i) => {
        let o = orders[i + 1];
        let top = d.filter(Boolean).sort((a, b) => (b.topField?.value ?? -Infinity) - (a.topField?.value ?? -Infinity))[0];
        if (top?.topField?.field) {
          o.topField = top.topField;
          return { field: top.topField, layer: top.layer, order: o.order, region: o };
        } else {
          return { field: top?.topField, layer: null, order: o.order, region: o };
        }
      });
      setCsn14PathState({ selectionKey, path: topFieldsByOrder });
    });

    return () => {
      cancelled = true;
    };
  }, [region, selectionKey, fetchData, retryCount]);

  const [csn, setCsn] = useState({})
  const [hoveredCsn, setHoveredCsn] = useState({})
  const [topUniquePaths, setTopUniquePaths] = useState([])
  const [maxUniquePaths, setMaxUniquePaths] = useState(0)
  const [csnMaxOrder, setCsnMaxOrder] = useState(14)
  const [csnThreshold, setCsnThreshold] = useState(0)
  const [sank, setSank] = useState(null)

  const [removeNone, setRemoveNone] = useState(false)
  const [shrinkNone, setShrinkNone] = useState(true)

  const [nodeFilter, setNodeFilter] = useState([])

  useEffect(() => {
    if(crossScaleNarrationUnique) {
      // filter our full set of paths to just ones that map to a top unique path
      // console.log("NARRATION", crossScaleNarration)
      const members = crossScaleNarrationUnique.uniquePathMemberships
      const uniquePaths = crossScaleNarrationUnique.uniquePaths
      if(uniquePaths.length < csnSlice) setCsnSlice(uniquePaths.length)
      let filteredPaths = members
        .slice(0, csnSlice).flat()
        .filter(d => d.path.filter(p => !!p).filter(p => p.field.value > csnThreshold).length === d.path.filter(p => !!p).length)
      
      // "unfiltered" may be a misnomer, but its not the sankey node filter
      setCrossScaleNarrationUnfiltered(filteredPaths)
        // we want to filter to only paths that match the nodeFilter if it has nodes in it
        // the nodeFilter can have 1 or more nodes. the nodes define an order and a field
        // we only let paths through if they have the field at that order
      if(nodeFilter.length) {
        // filteredPaths = filteredPaths.filter(d => d.path.filter(p => !!p).filter(p => nodeFilter.find(n => n.order == p.order && n.field == p.field.field)).length === nodeFilter.length)
        filteredPaths = filteredPaths.filter(d => {
          let ff = nodeFilter.map(nf => {
            return d.path.find(p => p?.order == nf.order && p?.field.field == nf.field)
              || (nf.field == "None" && !d.path.find(p => p?.order == nf.order))
          })
          return ff.filter(d => d).length
        })
      } 
      setCrossScaleNarrationFiltered(filteredPaths)
      let topUniques = uniquePaths.slice(0, csnSlice)
      if(nodeFilter.length) {
        topUniques = topUniques.filter(d => {
          let ff = nodeFilter.map(nf => {
            return d.path.find(p => p?.order == nf.order && p?.field.field == nf.field)
              || (nf.field == "None" && !d.path.find(p => p?.order == nf.order))
          })
          return ff.filter(d => d).length
        })
      }
      // console.log("top uniques", topUniques)
      setTopUniquePaths(topUniques)
    }
  }, [crossScaleNarrationUnique, csnSlice, csnThreshold, nodeFilter])

  useEffect(() => {
    if(crossScaleNarration && topUniquePaths.length) {
      // adjust the index if it's out of bounds (ie if we've reduced down to less paths than the index)
      const newCSNIndex = Math.min(crossScaleNarrationIndex, topUniquePaths.length - 1)
      // setCrossScaleNarrationIndex(newCSNIndex)
      const path = topUniquePaths[newCSNIndex]
      if(!path) {
        console.log("NO PATH?")
      } else {
        const filtered = path.path.filter(d => !!d).sort((a,b) => a.order - b.order)
        setCsn({...path, path: filtered, layers: csnLayers})
      }
    }
  }, [crossScaleNarrationIndex, crossScaleNarration, topUniquePaths])

  useEffect(() => {
    if(crossScaleNarration && topUniquePaths.length) {
      const path = topUniquePaths[hoveredCSNIndex]
      if(!path) {
        console.log("NO hovered PATH?")
      } else {
        const filtered = path.path.filter(d => !!d).sort((a,b) => a.order - b.order)
        setHoveredCsn({...path, path: filtered, layers: csnLayers})
      }
    }
  }, [hoveredCSNIndex, crossScaleNarration, topUniquePaths])



  const [zoomedRegion, setZoomedRegion] = useState(null)
  const [similarZoomedRegion, setSimilarZoomedRegion] = useState(null)
  function zoomARegion(region) {
    if(!region) return null
    let order = region.order + 2
    if(order > 14) order = 14
    const hilbert = new HilbertChromosome(order)
    const range = hilbert.fromRegion(region.chromosome, region.start, region.end)
    const zr = range[Math.round(range.length / 2)]
    return zr
  }

  useEffect(() => {
    const zr = zoomARegion(region)
    setZoomedRegion(zr)
  }, [region])

  const handleChangeCSNIndex = (e) => setCrossScaleNarrationIndex(e.target.value)
  const handleCsnMethodChange = (e) => setCsnMethod(e.target.value)

  const handleChangeCSNSlice = useCallback((e) => {
    setCsnSlice(e.target.value)
  }, [setCsnSlice])

  const handleChangeCSNThreshold = useCallback((e) => {
    setCsnThreshold(+e.target.value)
  }, [setCsnThreshold])

  const handleNodeFilter = useCallback((node) => {
    setNodeFilter((oldNodeFilter) => {
      if(oldNodeFilter.find(n => n.order == node.order && n.field.field == node.field.field)) {
        const filtered = oldNodeFilter.filter(n => n.order != node.order && n.field.field != node.field.field)
        console.log("filtering out", filtered)
        return [...filtered]
      } else {
        return [...oldNodeFilter, node]
      }
    })
  }, [setNodeFilter])

  const o14 = useMemo(() => {
    if (!region || region.order != 14) return null;
    if (layersState.selectionKey !== selectionKey || !layersState.layers.length) return null;
    return selectOrder14DetailData(layersState.layers, region);
  }, [region, selectionKey, layersState]);

  const activeCsn = useMemo(() => {
    if (region?.order == 14) {
      if (csn14PathState.selectionKey !== selectionKey || !csn14PathState.path) {
        return {};
      }
      return {
        path: csn14PathState.path,
        variants: selectOrder14CsnVariants(layersData, region),
      };
    }
    return csn;
  }, [region, selectionKey, csn14PathState, layersData, csn]);

  const [powerData, setPowerData] = useState(null)


  const badgeColors = {
    "Protein Function": "#D34747",
    "ClinVar Sig": "#D38647",
    "Conservation": "#2B7E7E",
    "GWAS": "#39A939"
  }

  function getNucleotideDisplay(channel) {
    if (!channel) return "Unavailable";
    if (channel.status === "failed") return "Load error";
    if (channel.status === "clipped") return "N/A (chrom end)";
    if (channel.status === "ok" && channel.point?.bytes) {
      const base = decoder.decode(channel.point.bytes)[0];
      if (base) return base;
    }
    return "Unavailable";
  }

  function getProteinFunction(d) {
    if (!d) return undefined;
    if (d["SIFT: deleterious"]) return 3;
    if (d["PolyPhen: probably damaging"]) return 2;
    if (d["PolyPhen: possibly damaging"]) return 1;
    return 0;
  }
  function getClinVarSig(d) {
    if (!d) return undefined;
    let keys = Object.keys(d);
    for (let i = 0; i < keys.length; i++) {
      let k = keys[i];
      if ((k.indexOf("ClinVar Sig") >= 0) && d[k]) {
        return d[k];
      }
    }
    return 0;
  }

  return (
    <div className="region-detail">
      <div className="header">
        <div className="header--brand">
          <LogoNav />
        </div>
        {/* <div className="header--navigation">
          <Link to={`/?region=${urlify(region)}`}>Back to map</Link>
        </div> */}
      </div>
      <div className="content">
        <div className="section">
          <h3>
            {showPosition(region)} <Link to={`/?region=${urlify(region)}`}>🗺️</Link>
          </h3>
          <div className="section-content">
            Order: {region.order}
            {/* {JSON.stringify(region)} */}
            {o14 && (() => {
              const { isSexChrom, isMhc } = o14.coverage;
              const catData = o14.categorical.status === "ok" ? o14.categorical.point?.data : null;
              const apcData = o14.apc.status === "ok" ? o14.apc.point?.data : null;
              const gwasData = o14.gwas.status === "ok" ? o14.gwas.point?.data : null;

              const badgeRows = [
                {
                  label: "Protein Function",
                  state: resolveOrder14ChannelState(getProteinFunction(catData), o14.categorical.status, { isSexChrom }),
                },
                {
                  label: "ClinVar Sig",
                  state: resolveOrder14ChannelState(getClinVarSig(catData), o14.categorical.status, { isSexChrom }),
                },
                {
                  label: "Conservation",
                  state: resolveOrder14ChannelState(apcData?.["apc_conservation_v2"], o14.apc.status, { isSexChrom }),
                },
                {
                  label: "GWAS",
                  state: resolveOrder14ChannelState(gwasData?.max_value, o14.gwas.status, { isSexChrom, isMhcExcluded: isMhc }),
                },
              ];

              const hasRetryableError = [
                o14.nucleotide.status,
                o14.categorical.sectionState.status,
                o14.apc.sectionState.status,
                o14.gwas.sectionState.status,
              ].some((s) => s === "failed" || s === "unavailable");

              return (
                <div className="order-14-data" data-selection-key={o14.selectionKey || ""}>
                  <span className="nucleotides">
                    Nucleotide: {getNucleotideDisplay(o14.nucleotide)}
                  </span>
                  {hasRetryableError && (
                    <button
                      type="button"
                      className="order-14-retry"
                      style={{ marginLeft: "8px" }}
                      onClick={() => setRetryCount((c) => c + 1)}
                    >
                      Retry failed layers
                    </button>
                  )}
                  <div className="badge-prototype">
                    Badge Prototype:<br></br>
                    {badgeRows.map(({ label, state }) => (
                      <div
                        key={label}
                        style={{ color: state.isError ? "#b45309" : state.active ? "black" : "gray" }}
                      >
                        {label}:{" "}
                        <span style={{ color: badgeColors[label] }}>{state.active ? "⏺" : ""}</span>{" "}
                        {state.status === "ok" ? showFloat(state.value) : state.text}
                      </div>
                    ))}
                  </div>
                  <span className="categorical">
                    <h4>FAVOR Categorical</h4>
                    {o14.categorical.sectionState.status === "ok" && catData ? (
                      Object.keys(catData).map(factor => {
                        let color = o14.categorical.entry.layer.fieldColor(factor);
                        let value = catData[factor];
                        return <div className="factor" key={factor} style={{opacity: value > 0 ? 1 : 0.35, backgroundColor: value > 0 ? "white" : "#f0f0f0"}}>
                          <b style={{color}}>{factor}</b><span> {value} </span>
                        </div>;
                      })
                    ) : (
                      <div
                        className="factor factor-status"
                        style={{ color: o14.categorical.sectionState.isError ? "#b45309" : "gray" }}
                      >
                        {o14.categorical.sectionState.text}
                      </div>
                    )}
                  </span>
                  <span className="apc">
                    <h4>FAVOR aPC</h4>
                    {o14.apc.sectionState.status === "ok" && apcData ? (
                      Object.keys(apcData).map(factor => {
                        let color = o14.apc.entry.layer.fieldColor(factor);
                        let value = apcData[factor];
                        return <div className="factor" key={factor} style={{opacity: value > 0 ? 1 : 0.35, backgroundColor: value > 0 ? "white" : "#f0f0f0"}}>
                          <b style={{color}}>{factor}</b><span> {value.toFixed(2)} </span>
                        </div>;
                      })
                    ) : (
                      <div
                        className="factor factor-status"
                        style={{ color: o14.apc.sectionState.isError ? "#b45309" : "gray" }}
                      >
                        {o14.apc.sectionState.text}
                      </div>
                    )}
                  </span>
                  <span className="gwas">
                    <h4>GWAS</h4>
                    {o14.gwas.sectionState.status === "ok" && gwasData ? (() => {
                      let fieldIndex = gwasData.max_field;
                      let field = o14.gwas.entry.layer.fieldColor.domain()[fieldIndex];
                      let value = gwasData.max_value;
                      return <div key={field || "gwas"} className="factor" style={{opacity: value > 0 ? 1 : 0.35, backgroundColor: value > 0 ? "white" : "#f0f0f0"}}>
                        {value > 0 && field ? <b style={{color: o14.gwas.entry.layer.fieldColor(field)}}>{field}</b> : ""}<span> {value.toFixed(2)} </span>
                      </div>;
                    })() : (
                      <div
                        className="factor factor-status"
                        style={{ color: o14.gwas.sectionState.isError ? "#b45309" : "gray" }}
                      >
                        {o14.gwas.sectionState.text}
                      </div>
                    )}
                  </span>
                </div>
              );
            })()}
          </div>
        </div>

        <div className="section csn">
          <h3>Cross-Scale Narration</h3>
          
          <div className="section-content">
            {region?.order < 14 ? <div className="csn-sankey">
              <div >
                
                <div className="sankey-editorial-controls">
                  <div className="checkboxes">
                    <input type="checkbox" checked={shrinkNone} onChange={e => setShrinkNone(e.target.checked)} />
                    <label htmlFor="shrinkNone">Shrink "None" nodes</label>
                  </div>
                  <input id="csn-slice-slider" type='range' min={1} max={maxUniquePaths - 1} value={csnSlice} onChange={handleChangeCSNSlice} />
                  <label htmlFor="csn-slice-slider">{crossScaleNarrationFiltered.length} paths ({csnSlice} unique)</label>

                  <br></br>
                  <input id="csn-threshold-slider" type='range' min={0} max={3} step="0.1" value={csnThreshold} onChange={handleChangeCSNThreshold} />
                  <label htmlFor="csn-threshold-slider">Factor score threshold: {csnThreshold}</label>
                  <br></br>
                  
                  <label>
                    <select id="csn-method-select" onChange={handleCsnMethodChange}>
                      <option value="sum">Sum</option>
                      <option value="normalizedSum">Normalized Sum</option>
                      <option value="max">Max</option>
                    </select>
                  </label>
                  <label htmlFor="csn-method-select">Method Select</label>
                  <br></br>
                </div>
                <Sankey 
                  width={stripsWidth}
                  height={800}
                  order={region.order}
                  paths={crossScaleNarrationUnfiltered}
                  filteredPaths={crossScaleNarrationFiltered}
                  tree={crossScaleNarration?.tree}
                  csn={csn}
                  hoveredCsn={hoveredCsn}
                  csnThreshold={csnThreshold}
                  shrinkNone={shrinkNone}
                  filter={nodeFilter}
                  onFilter={setNodeFilter} />

              </div>
            </div> : null }
            {/* <h3>Narration</h3> */}

            { region?.order < 14 ? <Summary
                  order={region.order}
                  paths={topUniquePaths}
                  onClick={(c) => {
                    let ind = topUniquePaths.findIndex(d => d == c)
                    if(ind == selectedCSNIndex) {
                      setSelectedCSNIndex(-1)
                    } else {
                      setSelectedCSNIndex(ind)
                    }
                  }}
                  onHover={(c) => {
                    let ind = topUniquePaths.findIndex(d => d == c)
                    setHoveredCSNIndex(ind)
                  }}
                /> : null }

            { region?.order < 14 ? <div className="lines">
              {topUniquePaths.map((d, i) => {
                return <CSNLine 
                  key={i} 
                  csn={d} 
                  order={region.order} 
                  highlight={i == crossScaleNarrationIndex} 
                  selected={i == selectedCSNIndex}
                  width={stripsWidth} 
                  height={25} 
                  onClick={(c) => {
                    console.log("selected", c)
                    let ind = topUniquePaths.findIndex(d => d == c)
                    // if(ind == selectedCSNIndex) {
                    //   setSelectedCSNIndex(-1)
                    // } else {
                      setSelectedCSNIndex(ind)
                    // }
                  }}
                  onHover={(c) => {
                    let ind = topUniquePaths.findIndex(d => d == c)
                    setHoveredCSNIndex(ind)
                  }}
                  />
              })}
            </div> : null }
            
            

            { region?.order < 14 ? <div>
              <b>Explore narrations of {topUniquePaths.length} unique top paths:</b>
            <div className="narration-slider">
              <input id="csn-slider" type='range' min={0} max={topUniquePaths.length - 1} value={crossScaleNarrationIndex} onChange={handleChangeCSNIndex} />
              <label htmlFor="csn-slider">Narration: {crossScaleNarrationIndex}</label>
            </div>
            </div> : null }
            <CSNSentence
              crossScaleNarration={activeCsn}
              order={region.order}
            />
            <div className="thumbs">
              {powerData && range(4, 15).map((order, i) => {
                let d = powerData.find(d => d?.order == order)
                // console.log("D", d)
                let thumbSize = stripsWidth/12 - 34
                // if(csn && csn.path) d = csn.path.find(d => d?.order == order)
                return (
                <div key={i} className={`csn-layer ${region.order == order ? "active" : ""}`} style={{width: (thumbSize+19) + "px", maxWidth: (thumbSize+19) + "px"}}>
                  <div className="csn-layer-header">
                    <span className="csn-order-layer">
                      {showKb(4 ** (14 - order))} (order {order})
                      <br></br> 
                      {d.layer ? d.layer.name : <span>N/A</span>} 
                    </span>
                    
                  </div>
                  
                  { d.layer ? <div className="csn-field-value">
                    <span className="csn-field" style={{color: d.layer.fieldColor(d.region.topField?.field)}}>{d.region.topField?.field}</span>  
                    {/* <span className="csn-value">{showFloat(d.field.value)}</span> */}
                  </div> : <span> N/A </span> }
                  { d.layer ? <RegionThumb region={d.region} highlights={powerData.map(n => n.region)} layer={d.layer} width={thumbSize} height={thumbSize} />
                  : <RegionThumb region={d.region} layer={null} width={thumbSize} height={thumbSize} />}
                  {/* { layersData?.length && <RegionThumb region={d.region} highlights={csn.map(n => n.region)} layer={layersData[5].layer} width={200} height={200} />} */}
                  {d ? <span className="csn-layer-links">
                      <Link to={`/?region=${urlify(d.region)}`}> 🗺️ </Link>
                      <Link to={`/region?region=${urlify(d.region)}`}> 📄 </Link>
                    </span> : null}
                </div> )

            })}
            </div>

            {/* <div className="strips" id="strips">
              {range(4, csnMaxOrder + 1).map((order, i) => {
                let d
                if(csn && csn.path) d = csn.path.find(d => d?.order == order)
                return (<div key={i} className={`csn-layer ${region.order == order ? "active" : ""}`}>
                  <div className="csn-layer-header">
                    <span className="csn-order-layer">
                      {order}: {d ? d.layer.name : ""} 
                    </span>
                    { d ? <span className="csn-layer-links">
                      <Link to={`/?region=${urlify(d.region)}`}> 🗺️ </Link>
                      <Link to={`/region?region=${urlify(d.region)}`}> 📄 </Link>
                    </span> : null }
                    { d ? <div className="csn-field-value">
                      <span className="csn-field" style={{color: d.layer.fieldColor(d.field.field)}}>{d.field.field}</span>  
                      <span className="csn-value">{showFloat(d.field.value)}</span>
                    </div> : null }
                  </div>
                  { d ? <RegionStrip region={d.region} highlights={csn.path.filter(d => !!d).map(n => n?.region)} layer={d.layer} width={stripsWidth - 500} height={40} />
                  : <div className="region-strip" style={{height: "40px"}}></div>}
                </div> )
            }) }
            </div>
 */}
            
            {/* { crossScaleNarration.length ? 
              <RegionThumb region={crossScaleNarration[1].region} layer={crossScaleNarration[1].layer} width={200} height={200} />
              : null } */}
          </div>
        </div>

        <div className="section genes">
          <h3>Genes</h3>
          <div className="section-content">
            <div>
              Genes inside region: {inside.length}
              {inside.length ? inside.map((d,i) => (
                <div key={d.hgnc} className="gene">
                  <span className="hgnc">{d.hgnc}</span> &nbsp;
                  {showPosition(d)}
                </div>)) 
              : null }
            </div>
            <div>
              Genes overlapping region: {outside.length}
            </div>
          </div>
        </div>

        
        <div className="section layers">
          <h3>Data Layers at order {region.order}</h3>
          <div className="section-content">
            {/* <span>{ranges.map(r => <>{showPosition(r)}<br/></>)}</span> */}
            <span>{showPosition(region)}</span>

            {layersData.length ? layersData.map((d, i) => {
              return (<div key={i} className="layer">
                <b>{d.layer.name}</b>
                <RegionStrip region={region} segments={100} layer={d.layer} width={stripsWidth - 500} height={40} />
                {d.data.map((r, j) => {
                  return j >= 0 ? (<div key={j} className="region">
                    {/* {showPosition(r)} -  */}
                    {/* <span style={{color: r.color}}>{r.field.field}</span> - {r.field.value} */}
                  </div>) : null
                })}
              </div> )
            }) : null}
          </div>
        </div>


      </div>
    </div>
  );
};

// Main component wrapper with ZoomProvider
const RegionDetail = () => {
  return (
    <ZoomProvider>
      <RegionDetailContent />
    </ZoomProvider>
  );
};

export default RegionDetail;
