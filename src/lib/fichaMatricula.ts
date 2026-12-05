/* ── La FICHA DE MATRÍCULA (Estudiantes › Fichas) ──
   Convierte la fila del Sheet en la ficha del estudiante, IGUAL a como se
   matriculó:
     - Título según el GRADO (regla del usuario): hasta Primero (id < 2) es
       "Primera Infancia"; de Segundo en adelante (id ≥ 2) es "Educación
       Básica". El subtítulo siempre es "Ficha de matrícula".
     - Secciones: la Parte 1 son los 5 datos del centro que MatricularView
       muestra (mismas etiquetas), y de ahí las PARTES del nivel con TODOS
       sus campos — nada de más, nada de menos.
     - REGLA DEL USUARIO: lo que esté VACÍO NO se coloca — si un valor quedó
       en blanco (p. ej. un padre con "No"), el campo NO aparece en la ficha;
       y si una sección entera se queda sin campos, la sección tampoco sale.
     - El correo de las PERSONAS (papá, mamá, responsable) es el DE ELLAS:
       al matricular, si la persona no dio correo, en su columna del Sheet
       quedó el correo DEL ESTUDIANTE (nie@clases.edu.sv) como respaldo de
       la cuenta; la ficha lo reconoce y lo muestra EN BLANCO.
   El MISMO objeto alimenta la vista en pantalla (estilo PDF) y el PDF de
   pdfmake (lib/fichaPdf.ts): una sola fuente de verdad. */

import {
  PARTES,
  cargarValores,
  textoDe,
  type Campo,
  type NivelEstudiante,
  type Parte,
} from '@/lib/estudiantePartes'
import { fechaCorta } from '@/lib/fechas'
import type { InfoCE } from '@/lib/sheetConfiguracion'

export interface CampoFicha {
  etiqueta: string
  valor: string
  /* Los campos largos (dirección, observaciones) van en SU propia línea,
     igual que en el formulario de matrícula */
  completo: boolean
}

export interface SeccionFicha {
  etiqueta: string
  titulo: string
  campos: CampoFicha[]
}

export interface FichaMatricula {
  nivel: NivelEstudiante
  titulo: string
  subtitulo: string
  nombre: string
  nie: string
  grado: string
  secciones: SeccionFicha[]
}

export const SUBTITULO_FICHA = 'Ficha de matrícula'

/* El título de la ficha según la etapa (mismo corte que Actualizar y
   Matricular: básica = Segundo en adelante) */
export function tituloDeNivel(nivel: NivelEstudiante): string {
  return nivel === 'educacion-basica' ? 'Educación Básica' : 'Primera Infancia'
}

/* Parte 1 de la matrícula: los 5 datos del centro con las MISMAS etiquetas
   que usa MatricularView (leídos del Sheet de configuración). */
const CAMPOS_CENTRO: { etiqueta: string; clave: keyof InfoCE }[] = [
  { etiqueta: 'Código de infraestructura', clave: 'codigoInfraestructura' },
  { etiqueta: 'Centro Educativo', clave: 'centroEducativo' },
  { etiqueta: 'Departamento', clave: 'departamento' },
  { etiqueta: 'Municipio', clave: 'municipio' },
  { etiqueta: 'Distrito', clave: 'distrito' },
]

function seccionDeCentro(nivel: NivelEstudiante, centro: InfoCE | null): SeccionFicha {
  return {
    etiqueta: 'Parte 1',
    titulo:
      nivel === 'educacion-basica'
        ? 'Datos del centro escolar'
        : 'Datos generales del centro educativo',
    /* Sin configuración del centro (o sin leerse) NO queda ningún campo:
       los vacíos no se colocan (regla del usuario) y la sección entera
       desaparece si se queda sin campos */
    campos: CAMPOS_CENTRO.map((campo) => ({
      etiqueta: campo.etiqueta,
      valor: centro ? (centro[campo.clave] ?? '') : '',
      completo: false,
    })).filter((campo) => campo.valor.trim().length > 0),
  }
}

/* El valor listo para MOSTRAR: cargarValores deja los campos de fecha en
   ISO (yyyy-mm-dd) porque el formulario lo necesita en el input, pero la
   ficha muestra FECHAS EN FORMATO DE EL SALVADOR dd/mm/aaaa (regla del
   usuario). fechaCorta entiende el ISO y también lo que ya esté en
   dd/mm/aaaa u otro formato del Sheet; si no se entiende, deja blanco. */
function campoFicha(campo: Campo, valores: Record<string, string | string[]>): CampoFicha {
  const valor = textoDe(valores, campo.clave)
  return {
    etiqueta: campo.etiqueta,
    valor: campo.tipo === 'fecha' ? fechaCorta(valor) : valor,
    completo: campo.ancho === 'completo',
  }
}

/* El correo de una PERSONA (papá, mamá, responsable…) es el DE ELLA. Al
   matricular, si la persona no dio correo, en su columna del Sheet se
   escribió el correo DEL ESTUDIANTE (nie@clases.edu.sv) como respaldo de la
   cuenta de Google — la ficha lo reconoce y lo deja EN BLANCO (regla del
   usuario: debe ser el de la persona y si no, nada). */
function correoDePersona(campo: Campo, valor: string, fila: Record<string, string>): string {
  if (!campo.columna.startsWith('Correo electrónico (')) return valor
  const respaldo = `${(fila['NIE'] ?? '').trim().toLowerCase()}@clases.edu.sv`
  return valor.trim().toLowerCase() === respaldo ? '' : valor
}

/* Convierte una Parte de la matrícula en una sección de la ficha: cada
   campo LLENADO de la parte sale con su etiqueta y su valor; los VACÍOS no
   se colocan (regla del usuario — p. ej. un padre con "No" no aporta nada). */
function seccionDeParte(parte: Parte, fila: Record<string, string>): SeccionFicha {
  const valores = cargarValores(parte, fila)
  const campos: CampoFicha[] = []
  for (const campo of parte.campos) {
    /* "Grado (id)" NO se llenó en la matrícula: se recalcula al guardar */
    if (campo.tipo === 'derivado-grado') continue
    const fichado = campoFicha(campo, valores)
    fichado.valor = correoDePersona(campo, fichado.valor, fila)
    if (fichado.valor.trim().length > 0) campos.push(fichado)
    /* El texto de "Otro (especifique)" vive junto a su campo: si no tiene
       campo PROPIO en la parte, sale como fila aparte (igual que en el
       formulario). Si ya tiene campo propio, no se duplica. Vacío: tampoco. */
    const otro = campo.otro
    if (otro && !parte.campos.some((x) => x.clave === otro.clave)) {
      const valorOtro = textoDe(valores, otro.clave).trim()
      if (valorOtro.length > 0) {
        campos.push({
          etiqueta: otro.etiqueta || `Especifique (${campo.etiqueta})`,
          valor: valorOtro,
          completo: false,
        })
      }
    }
  }
  return { etiqueta: parte.etiqueta, titulo: parte.titulo, campos }
}

export function construirFicha(
  nivel: NivelEstudiante,
  fila: Record<string, string>,
  centro: InfoCE | null,
): FichaMatricula {
  return {
    nivel,
    titulo: tituloDeNivel(nivel),
    subtitulo: SUBTITULO_FICHA,
    nombre: `${(fila['Nombres'] ?? '').trim()} ${(fila['Apellidos'] ?? '').trim()}`.replace(/ {2,}/g, ' ').trim(),
    nie: (fila['NIE'] ?? '').trim(),
    grado: (fila['Grado que cursa'] ?? '').trim(),
    /* Las secciones que se quedaron sin campos llenados NO se colocan */
    secciones: [
      seccionDeCentro(nivel, centro),
      ...PARTES[nivel].map((parte) => seccionDeParte(parte, fila)),
    ].filter((seccion) => seccion.campos.length > 0),
  }
}

/* Nombre de archivo sin espacios ni acentos: "Parvularia 6" → parvularia-6 */
export function slugDe(texto: string): string {
  return texto
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}
