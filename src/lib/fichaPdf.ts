/* ── PDF de la Ficha de Matrícula (pdfmake) ──
   Las fichas (una, o las de TODO un grado) se convierten a un documento
   pdfmake con el MISMO orden que la pantalla: título, subtítulo, resumen del
   estudiante y las secciones — SOLO con los campos llenados (los vacíos no
   se colocan, regla del usuario). El encabezado de cada parte NO repite el
   NIE: el estudiante ya está identificado en el resumen (regla del usuario).
   LÍMITES (regla del usuario): Primera Infancia cabe en MÁXIMO 4 páginas y
   Educación Básica en 2. Para cumplirse: A4 con márgenes de 32pt, campos en
   DOS columnas (los largos en su propia línea) y letra compacta.
   pdfmake se importa CON PEREZA dentro de las funciones (pesa ~1 MB y no
   debe ir en el arranque de la app). */

import type { CampoFicha, FichaMatricula, SeccionFicha } from '@/lib/fichaMatricula'

/* La forma MÍNIMA de pdfmake que usamos (el módulo real trae más) */
interface DocumentoPdf {
  download: (nombre?: string, cb?: () => void) => void
}

interface PdfMake {
  vfs: unknown
  fonts: unknown
  addVirtualFileSystem?: (fs: unknown) => void
  createPdf: (documento: unknown) => DocumentoPdf
}

/* ── Colores y letra (los mismos tonos del proyecto) ── */
const TINTA = '#0f172a'
const GRIS = '#64748b'
const LINEA = '#e2e8f0'
const FONDO_SECCION = '#eef2ff'
const PRIMARIO = '#4338ca'

/* Margen de pdfmake: [izquierda, arriba, derecha, abajo] */
const MARGEN_PAGINA: [number, number, number, number] = [32, 34, 32, 42]

/* Tabla sin bordes ni relleno extra (el estilo lo ponen las celdas) */
const SIN_BORDES = {
  hLineWidth: () => 0,
  vLineWidth: () => 0,
  paddingLeft: () => 0,
  paddingRight: () => 0,
  paddingTop: () => 0,
  paddingBottom: () => 0,
}

/* Celda de UN campo: etiqueta chiquita arriba y la respuesta debajo con
   línea (estilo formulario). Respuesta vacía = espacio en blanco. */
function celdaCampo(campo: CampoFicha): Record<string, unknown> {
  const celda: Record<string, unknown> = {
    stack: [
      { text: campo.etiqueta, fontSize: 6.5, bold: true, color: GRIS, margin: [0, 0, 0, 1] },
      {
        text: campo.valor.length > 0 ? campo.valor : ' ',
        fontSize: 9,
        color: TINTA,
        decoration: 'underline',
        decorationColor: LINEA,
        margin: [0, 0, 0, 3],
      },
    ],
  }
  if (campo.completo) celda.colSpan = 2
  return celda
}

/* Une los campos en filas de a DOS (los "completos" van solos, a todo el
   ancho) — el mismo reparto que la pantalla */
function filasDeCampos(campos: CampoFicha[]): Record<string, unknown>[][] {
  const filas: Record<string, unknown>[][] = []
  let pendiente: CampoFicha | null = null
  const vacia = () => ({ text: '' })
  const cerrarPendiente = () => {
    if (pendiente) {
      filas.push([celdaCampo(pendiente), vacia()])
      pendiente = null
    }
  }
  for (const campo of campos) {
    if (campo.completo) {
      cerrarPendiente()
      filas.push([celdaCampo(campo), vacia()])
    } else if (pendiente) {
      filas.push([celdaCampo(pendiente), celdaCampo(campo)])
      pendiente = null
    } else {
      pendiente = campo
    }
  }
  cerrarPendiente()
  return filas
}

/* Encabezado de la parte: "Parte 2.1 · Datos del estudiante". SIN NIE:
   el estudiante ya queda identificado en el resumen bajo el título
   (regla del usuario) y el encabezado repite la misma banda en todas
   las páginas de la ficha. */
function tablaSeccion(seccion: SeccionFicha): Record<string, unknown>[] {
  const bloque: Record<string, unknown>[] = [
    {
      margin: [0, 8, 0, 0],
      table: {
        widths: ['*'],
        body: [
          [
            {
              text: `${seccion.etiqueta} · ${seccion.titulo}`,
              fontSize: 9,
              bold: true,
              color: PRIMARIO,
              fillColor: FONDO_SECCION,
              margin: [6, 3, 6, 3],
            },
          ],
        ],
      },
      layout: {
        ...SIN_BORDES,
        paddingLeft: () => 6,
        paddingRight: () => 6,
        paddingTop: () => 3,
        paddingBottom: () => 3,
      },
    },
  ]
  /* Las secciones llegan SIN campos vacíos (fichaMatricula), así que esto
     solo protege de un cuerpo de tabla vacío si algo cambiara arriba */
  const filas = filasDeCampos(seccion.campos)
  if (filas.length > 0) {
    bloque.push({
      margin: [0, 2, 0, 0],
      table: { widths: ['50%', '50%'], body: filas },
      layout: SIN_BORDES,
    })
  }
  return bloque
}

/* Resumen del estudiante justo bajo el título */
function resumenDeFicha(ficha: FichaMatricula): Record<string, unknown> {
  const dato = (etiqueta: string, valor: string, negrita: boolean): Record<string, unknown> => ({
    stack: [
      { text: etiqueta, fontSize: 6.5, bold: true, color: GRIS, margin: [0, 0, 0, 1] },
      { text: valor.length > 0 ? valor : ' ', fontSize: 9.5, bold: negrita, color: TINTA },
    ],
  })
  return {
    margin: [0, 8, 0, 0],
    table: {
      widths: ['50%', '25%', '25%'],
      body: [
        [
          dato('Nombre completo del estudiante', ficha.nombre, true),
          dato('NIE', ficha.nie, false),
          dato('Grado que cursa', ficha.grado, false),
        ],
      ],
    },
    layout: {
      hLineWidth: () => 0.75,
      vLineWidth: () => 0,
      hLineColor: () => TINTA,
      paddingLeft: () => 0,
      paddingRight: () => 0,
      paddingTop: () => 2,
      paddingBottom: () => 3,
    },
  }
}

/* Bloque de UNA ficha: título + subtítulo + resumen + secciones */
function bloqueFicha(ficha: FichaMatricula): Record<string, unknown>[] {
  return [
    {
      text: ficha.titulo,
      fontSize: 15,
      bold: true,
      alignment: 'center',
      color: TINTA,
      margin: [0, 4, 0, 0],
    },
    {
      text: ficha.subtitulo,
      fontSize: 11,
      alignment: 'center',
      color: GRIS,
      margin: [0, 1, 0, 4],
    },
    resumenDeFicha(ficha),
    ...ficha.secciones.flatMap((seccion) => tablaSeccion(seccion)),
  ]
}

/* Documento completo: cada ficha empieza en página nueva */
export function crearDocumentoFicha(fichas: FichaMatricula[]): Record<string, unknown> {
  const contenido: Record<string, unknown>[] = []
  fichas.forEach((ficha, indice) => {
    const bloque = bloqueFicha(ficha)
    const primero = bloque[0]
    if (indice > 0 && primero) primero.pageBreak = 'before'
    contenido.push(...bloque)
  })
  return {
    content: contenido,
    pageSize: 'A4',
    pageMargins: MARGEN_PAGINA,
    defaultStyle: { font: 'Roboto' },
    footer: (pagina: number, total: number) => ({
      text: `Página ${pagina} de ${total}`,
      fontSize: 7,
      color: GRIS,
      alignment: 'center',
      margin: [0, 6, 0, 0],
    }),
  }
}

/* Carga CON PEREZA de pdfmake + fuentes. pdfmake es UMD: la instancia y el
   mapa de fuentes pueden llegar como default del módulo o como el módulo
   mismo; se busca el objeto que realmente tiene createPdf. En 0.3.x el vfs
   trae Roboto con Medium en lugar de Bold, así que el mapa de fuentes se
   declara aquí. */
let pdfCargado: Promise<PdfMake> | null = null

async function pdfMakeCargado(): Promise<PdfMake> {
  if (!pdfCargado) {
    pdfCargado = (async () => {
      const modulo = (await import('pdfmake/build/pdfmake.js')) as unknown
      const vfs = (await import('pdfmake/build/vfs_fonts.js')) as unknown
      const pdfMake = [modulo, (modulo as { default?: unknown }).default].find(
        (c) => !!c && typeof (c as PdfMake).createPdf === 'function',
      ) as PdfMake | undefined
      if (!pdfMake) throw new Error('pdfmake no se pudo cargar.')
      const mapaVfs = [(vfs as { default?: unknown }).default, vfs].find(
        (c) => !!c && typeof c === 'object' && 'Roboto-Regular.ttf' in (c as Record<string, unknown>),
      ) as Record<string, string> | undefined
      if (!mapaVfs) throw new Error('las fuentes de pdfmake no se pudieron cargar.')
      /* pdfmake 0.3 registra el vfs con addVirtualFileSystem (el asignar
         .vfs ya no alimenta la lectura de fuentes); en 0.2 era .vfs */
      if (typeof pdfMake.addVirtualFileSystem === 'function') {
        pdfMake.addVirtualFileSystem(mapaVfs)
      } else {
        pdfMake.vfs = mapaVfs
      }
      return pdfMake
    })()
  }
  return pdfCargado
}

/* Descarga las fichas (una, o las de un grado) en UN PDF: cada ficha
   arranca en página nueva. */
export async function descargarFichasPdf(fichas: FichaMatricula[], archivo: string): Promise<void> {
  if (fichas.length === 0) throw new Error('No hay fichas para descargar.')
  const pdfMake = await pdfMakeCargado()
  pdfMake.createPdf(crearDocumentoFicha(fichas)).download(archivo)
}
