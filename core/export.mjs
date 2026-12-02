// A typed JSON Pointer table round-trips arrays, nulls, exact string prices and empty objects.
const escape = s => String(s).replace(/~/g,'~0').replace(/\//g,'~1');
export function exportRows(obj) {
  const rows=[];
  function visit(value,path) {
    const type=value===null?'null':Array.isArray(value)?'array':typeof value;
    if (value && typeof value==='object') {
      rows.push([path,type,type==='array'?'[]':'{}']);
      for(const [k,v] of Object.entries(value)) visit(v,path+'/'+escape(k));
    } else rows.push([path,type,JSON.stringify(value)]);
  }
  visit(obj,'');
  return rows;
}
export function toCsv(value) {
  const quote=s=>'"'+s.replace(/"/g,'""')+'"';
  return [['json_pointer','type','json_value'],...exportRows(value)].map(row=>row.map(quote).join(',')).join('\r\n')+'\r\n';
}
