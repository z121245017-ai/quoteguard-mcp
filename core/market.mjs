import {cmp} from './math.mjs';

export const SOL = 'So11111111111111111111111111111111111111112';
export const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
export const MINT = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export function resolveAsset(assets, query) {
  if (typeof query !== 'string') throw Error('Expected a ticker or Solana mint');
  const exact = assets.find(a => a.mint === query);
  if (exact) return exact;
  const found = assets.filter(a => a.symbol.toLowerCase() === query.trim().toLowerCase());
  if (found.length !== 1) throw Error(found.length ? 'Ambiguous ticker; use the mint' : 'Unknown token; use a Solana mint in live mode');
  return found[0];
}
export function poolChoice(rows, a) {
  const candidates = (rows || []).map((row,i) => ({row,i})).filter(({row}) =>
    ['base','quote'].some(s => row.relationships?.[s + '_token']?.data?.id === 'solana_' + a.mint));
  const priority = r => {
    if (r.attributes.address === a.discovery_pool) return 3;
    const mints = ['base','quote'].map(s => r.relationships[s + '_token'].data.id);
    return mints.includes('solana_' + SOL) && mints.includes('solana_' + USDC) ? 2 : 1;
  };
  candidates.sort((x,y) => priority(y.row) - priority(x.row) ||
    cmp(y.row.attributes.reserve_in_usd || '0', x.row.attributes.reserve_in_usd || '0'));
  return candidates[0];
}
export function fact(e, key, path) {
  const value = e.read(key,path);
  if (value == null || typeof value === 'object') return undefined;
  return {value:String(value), cite:e.cite(key,path)};
}
export function market(e, a) {
  const m = a.mint, pk = 'pools:' + m, ik = 'info:' + m, ok = 'ohlcv:' + m;
  const infoOK = e.read(ik,'/data/attributes/address') === m;
  const info = path => infoOK ? fact(e,ik,'/data/attributes/' + path) : undefined;
  const pools = e.read(pk,'/data') || [];
  const pi = pools.findIndex(row => row.attributes.address === a.pool &&
    ['base','quote'].some(s => row.relationships?.[s+'_token']?.data?.id === 'solana_'+m));
  const direct=e.read('directPool','/data');
  const useDirect=direct && direct.attributes.address===a.pool &&
    ['base','quote'].some(s=>direct.relationships?.[s+'_token']?.data?.id==='solana_'+m) &&
    (pi<0 || e.records.get('directPool').fetched_at_utc>=e.records.get(pk).fetched_at_utc);
  const poolKey=useDirect?'directPool':pk, poolRoot=useDirect?'/data':'/data/'+pi;
  const pool = path => !useDirect && pi<0 ? undefined : fact(e,poolKey,poolRoot+'/attributes/'+path);
  const rawCandles = e.read(ok,'/data/attributes/ohlcv_list') || [];
  const candle = (index, field) => fact(e,ok,'/data/attributes/ohlcv_list/'+index+'/'+field);
  const spot = fact(e,'onchain','/data/attributes/token_prices/'+m);
  const simple = a.coin_id && fact(e,'simple','/'+a.coin_id+'/usd');
  const price = a.coin_id ? simple : candle(0,4);
  const time = a.coin_id ? fact(e,'simple','/'+a.coin_id+'/last_updated_at') : candle(0,0);
  return {info,pool,candle,price,time,spot,decimals:info('decimals'),liquidity:pool('reserve_in_usd'),
    candles:rawCandles, mint:info('address'), symbol:info('symbol'), poolAddress:pool('address'),
    poolBindings:!useDirect && pi<0 ? [] : ['base','quote'].map(s => e.cite(poolKey,poolRoot+'/relationships/'+s+'_token/data/id'))};
}
