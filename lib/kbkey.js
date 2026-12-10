// Clave de coincidencia para la Base de Conocimiento: categoría + título normalizado.
// Dos incidentes con la misma categoría y el mismo título (sin acentos, números ni signos)
// se consideran la misma incidencia y alimentan un solo artículo.
function norm(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim();
}
function makeKey(categoria, titulo) { return norm(categoria) + '|' + norm(titulo); }
module.exports = { norm, makeKey };
