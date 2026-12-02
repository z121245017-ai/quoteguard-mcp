const encoder = new TextEncoder();
export const attribution = {
  market: 'Data provided by CoinGecko', market_url: 'https://www.coingecko.com/',
  onchain: 'On-chain data provided by GeckoTerminal', onchain_url: 'https://www.geckoterminal.com/'
};

export async function digest(text) {
  const bytes = await crypto.subtle.digest('SHA-256', encoder.encode(text));
  return Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2, '0')).join('');
}

export function pointer(root, path) {
  if (path === '') return root;
  if (typeof path !== 'string' || !path.startsWith('/')) return undefined;
  let value = root;
  for (const part of path.slice(1).split('/')) {
    const key = part.replace(/~1/g, '/').replace(/~0/g, '~');
    if (!value || typeof value !== 'object' || !Object.hasOwn(value, key)) return undefined;
    value = value[key];
  }
  return value;
}

export function parseExact(raw) {
  return JSON.parse(raw, (_key, value, ctx) => typeof value === 'number' ? ctx.source : value);
}

export class Evidence {
  records = new Map();
  async add(key, rec, kind = 'market') {
    const sha = await digest(rec.raw);
    if (rec.response_sha256 !== undefined && sha !== rec.response_sha256) throw Error('Response digest mismatch for ' + key);
    const body = parseExact(rec.raw);
    const commitment = await digest(JSON.stringify([rec.endpoint, rec.fetched_at_utc, sha, kind]));
    const record = {...rec, response_sha256: sha, body, commitment, kind};
    this.records.set(key, record);
    return record;
  }
  async local(key, value, time, kind) {
    return this.add(key, {endpoint: 'urn:quoteguard:' + kind, fetched_at_utc: time, raw: JSON.stringify(value)}, kind);
  }
  read(key, path = '') {
    return pointer(this.records.get(key)?.body, path);
  }
  cite(key, path = '') {
    const r = this.records.get(key);
    if (!r || this.read(key, path) === undefined) return undefined;
    return {citation_id: 'qg:' + r.commitment + '#' + path, endpoint: r.endpoint,
      fetched_at_utc: r.fetched_at_utc, raw_json_path: path, response_sha256: r.response_sha256,
      source_kind: r.kind, record_key: key};
  }
  fork() {
    const next = new Evidence();
    next.records = new Map(this.records);
    return next;
  }
}
export function indexCitations(items) {
  return Object.fromEntries(items.filter(Boolean).map(c => [c.citation_id, c]));
}

export function liveBodies(ctx,index) {
  if(ctx.mode!=='live')return {};
  const keys=new Set(Object.values(index).filter(c=>c.source_kind==='market').map(c=>c.record_key));
  return {raw_responses:Object.fromEntries([...keys].map(key=>[key,ctx.evidence.records.get(key).raw]))};
}

export async function openFreeze(raw, seal, publicKey) {
  const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('raw', b64(publicKey), 'Ed25519', false, ['verify']);
  const valid = await crypto.subtle.verify('Ed25519', key, b64(seal.signature), encoder.encode(raw));
  if (!valid || await digest(raw) !== seal.sha256) throw Error('Snapshot signature or file digest mismatch');
  const freeze = JSON.parse(raw);
  if (freeze.format !== 'quoteguard.capture.v1') throw Error('Unsupported capture');
  const evidence = new Evidence();
  await Promise.all(Object.entries(freeze.records).map(([k, r]) => evidence.add(k, r)));
  return {mode:'snapshot', id:seal.sha256, assets:freeze.assets, evidence,
    now:() => freeze.captured_at_utc, captured_at_utc:freeze.captured_at_utc};
}
