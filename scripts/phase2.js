const statusEl = document.getElementById('status');
const resultsEl = document.getElementById('results');
const queryInput = document.getElementById('query');
const languageInput = document.getElementById('language');
const tabs = [...document.querySelectorAll('[data-view]')];
let view = 'sections';
const db = window.jcSupabase;

function cleanQuery() { return queryInput.value.trim().replace(/[\u0000-\u001f]/g, '').slice(0, 100); }
function urlOrNull(value) { try { const u = new URL(value); return ['http:', 'https:'].includes(u.protocol) ? u.href : null; } catch { return null; } }
function node(tag, text, cls) { const e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e; }
function render(record) {
  const card = node('article', '', 'result');
  card.append(node('h2', record.title));
  if (record.meta) card.append(node('p', record.meta, 'meta'));
  if (record.body) card.append(node('p', record.body));
  const href = urlOrNull(record.source);
  if (href) { const a = node('a', 'Open source'); a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer'; card.append(a); }
  resultsEl.append(card);
}
function empty(message) { resultsEl.append(node('div', message, 'empty')); }
async function sectionSearch(term) {
  const columns = 'id,statute_id,section_number,heading,full_text,offence_description,punishment,source_citation,verification_status,statute:statutes(id,name,short_name,year,source_url)';
  const unique = new Map();
  const add = rows => (rows || []).forEach(row => unique.set(row.id, row));
  if (!term) {
    const {data,error} = await db.from('statute_sections').select(columns).eq('verification_status','verified').order('sort_key_num').limit(100);
    if (error) throw error;
    add(data);
    return [...unique.values()];
  }
  const pattern = `%${term}%`;
  const [numberRes, headingRes, textRes, statuteRes] = await Promise.all([
    db.from('statute_sections').select(columns).eq('verification_status','verified').ilike('section_number',pattern).limit(60),
    db.from('statute_sections').select(columns).eq('verification_status','verified').ilike('heading',pattern).limit(60),
    db.from('statute_sections').select(columns).eq('verification_status','verified').ilike('offence_description',pattern).limit(60),
    Promise.all([
      db.from('statutes').select('id').eq('verification_status','verified').ilike('name',pattern).limit(30),
      db.from('statutes').select('id').eq('verification_status','verified').ilike('short_name',pattern).limit(30)
    ])
  ]);
  [numberRes,headingRes,textRes].forEach(r => { if(r.error) throw r.error; add(r.data); });
  const [longNames,shortNames] = statuteRes;
  if (longNames.error) throw longNames.error;
  if (shortNames.error) throw shortNames.error;
  const statuteIds = [...new Set([...(longNames.data||[]),...(shortNames.data||[])].map(x=>x.id))];
  if (statuteIds.length) {
    const {data,error}=await db.from('statute_sections').select(columns).eq('verification_status','verified').in('statute_id',statuteIds).limit(120);
    if(error) throw error;
    add(data);
  }
  return [...unique.values()].slice(0,150);
}
async function glossarySearch(term) {
  let q=db.from('legal_glossary_terms').select('id,term,normalized_term,topic,jurisdiction,source_url').eq('status','published').eq('is_published',true).eq('verification_status','verified').order('normalized_term').limit(100);
  if(term) q=q.ilike('normalized_term',`%${term}%`);
  const {data,error}=await q;
  if(error) throw error;
  const ids=(data||[]).map(x=>x.id);
  let definitions=[];
  if(ids.length){
    const result=await db.from('legal_glossary_definitions').select('term_id,language_code,definition,source_url').in('term_id',ids).eq('language_code',languageInput.value).eq('verification_status','verified');
    if(result.error) throw result.error;
    definitions=result.data||[];
  }
  return (data||[]).map(termRow=>({...termRow,definition:definitions.find(x=>x.term_id===termRow.id)}));
}
async function search() {
  resultsEl.replaceChildren();
  if(!db){statusEl.textContent='The database client could not initialize. Reload the page or contact support.';return;}
  const term=cleanQuery(); statusEl.textContent='Searching published, verified records…';
  try{
    if(view==='sections'){
      const rows=await sectionSearch(term);
      rows.forEach(row=>render({title:`${row.statute?.short_name||row.statute?.name||'Statute'} — Section ${row.section_number}${row.heading?`: ${row.heading}`:''}`,meta:[row.statute?.year,row.statute?.name,row.source_citation].filter(Boolean).join(' · '),body:row.full_text||row.offence_description||row.punishment||'',source:row.statute?.source_url}));
      statusEl.textContent=`${rows.length} verified section${rows.length===1?'':'s'} shown (maximum 150 per search).`;
      if(!rows.length) empty('No matching verified section is available. Unverified entries are intentionally hidden.');
    }else{
      const rows=await glossarySearch(term);
      rows.forEach(row=>render({title:row.term,meta:[row.topic,row.jurisdiction].filter(Boolean).join(' · '),body:row.definition?.definition||'No verified definition is available in the selected language.',source:row.definition?.source_url||row.source_url}));
      statusEl.textContent=`${rows.length} published, verified glossary term${rows.length===1?'':'s'} found.`;
      if(!rows.length) empty('No matching published, verified term is available. The glossary table requires the Phase 1 migration and reviewed entries.');
    }
  }catch(error){
    console.error('Quick reference search error',error);
    statusEl.textContent='Search is unavailable. Confirm that the Phase 1 migration is installed and that you can reach Supabase.';
    empty('Database query failed; no records were changed.');
  }
}
tabs.forEach(button=>button.addEventListener('click',()=>{view=button.dataset.view;tabs.forEach(x=>x.setAttribute('aria-pressed',String(x===button)));search();}));
document.getElementById('search-form').addEventListener('submit',event=>{event.preventDefault();search();});
languageInput.addEventListener('change',()=>{if(view==='glossary')search();});
search();
