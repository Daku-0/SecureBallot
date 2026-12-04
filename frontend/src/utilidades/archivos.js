import readXlsxFile from 'read-excel-file';

/**
 * Lee un archivo CSV o Excel (.xlsx) y devuelve filas como objetos con las
 * cabeceras normalizadas (minúsculas, sin tildes ni espacios). Solo convierte el
 * formato: TODA la validación la hace el servidor en la vista previa.
 */
export const normalizarCabecera = (t) => String(t ?? '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, '');

/** CSV con comillas, separador ',' o ';' (se detecta en la cabecera) y saltos de línea dentro de comillas. */
export function parsearCsv(texto) {
  const limpio = texto.replace(/^﻿/, '');
  const primera = limpio.split(/\r?\n/, 1)[0] ?? '';
  const sep = (primera.match(/;/g) || []).length > (primera.match(/,/g) || []).length ? ';' : ',';
  const filas = []; let fila = []; let campo = ''; let comillas = false;
  for (let i = 0; i < limpio.length; i++) {
    const c = limpio[i];
    if (comillas) {
      if (c === '"' && limpio[i + 1] === '"') { campo += '"'; i++; } else if (c === '"') comillas = false; else campo += c;
    } else if (c === '"') comillas = true;
    else if (c === sep) { fila.push(campo); campo = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && limpio[i + 1] === '\n') i++;
      fila.push(campo); filas.push(fila); fila = []; campo = '';
    } else campo += c;
  }
  if (campo !== '' || fila.length) { fila.push(campo); filas.push(fila); }
  return filas.filter((f) => f.some((v) => String(v).trim() !== ''));
}

function aObjetos(matriz) {
  if (matriz.length < 2) return [];
  const cabeceras = matriz[0].map(normalizarCabecera);
  return matriz.slice(1).map((f) => Object.fromEntries(cabeceras.map((c, i) => [c, f[i] === null || f[i] === undefined ? '' : String(f[i]).trim()])));
}

export async function leerArchivoTabular(archivo) {
  const nombre = archivo.name.toLowerCase();
  if (nombre.endsWith('.xlsx')) return aObjetos(await readXlsxFile(archivo));
  if (nombre.endsWith('.csv') || nombre.endsWith('.txt')) return aObjetos(parsearCsv(await archivo.text()));
  throw new Error('Formato no admitido: usa un archivo .csv o .xlsx');
}
