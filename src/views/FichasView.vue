<script setup lang="ts">
// ─────────────────────────────────────────────────────────────
// ESTUDIANTES › FICHAS. La ficha de matrícula con estilo de PDF:
//   1. BUSCADOR en tiempo real (desde 3 letras, sobre LAS DOS hojas del
//      libro, igual que Actualizar).
//   2. Al elegir un estudiante se muestra la FICHA COMPLETA en pantalla
//      (visual de página): título según su GRADO — hasta Primero es
//      "Primera Infancia" y de Segundo en adelante "Educación Básica" — con
//      el subtítulo "Ficha de matrícula", y después TODOS los datos LLENADOS
//      de la matrícula (Parte 1 del centro + las partes del nivel), estilo
//      formulario. NADA DE MÁS: los campos VACÍOS NO se colocan (regla del
//      usuario), y si una sección se queda sin campos no sale.
//   3. DESCARGAR PDF (pdfmake): Primera Infancia cabe en MÁXIMO 4 páginas y
//      Educación Básica en 2 (los estilos de lib/fichaPdf.ts están ajustados
//      para eso).
//   4. Si NO se eligió estudiante, está la opción DESCARGAR POR GRADO: un
//      PDF con la ficha de cada estudiante matriculado en el grado elegido
//      (una ficha por página), con la acción "listar" del Apps Script.
// La ficha es SOLO LECTURA: no edita nada y no usa borrador.
// ─────────────────────────────────────────────────────────────
import { computed, onMounted, ref, watch } from 'vue'

import {
  nivelDeGrado,
  nivelDeHoja,
  nombreNivel,
} from '@/lib/estudianteActualizar'
import { hojaDeNivel, type NivelEstudiante } from '@/lib/estudiantePartes'
import { GRADOS } from '@/lib/estudiantes'
import { construirFicha, slugDe, type FichaMatricula } from '@/lib/fichaMatricula'
import { descargarFichasPdf } from '@/lib/fichaPdf'
import {
  INFO_CE_VACIA,
  infoCEGuardada,
  leerInfoCE,
  sheetConfigurado as sheetConfiguracionConfigurado,
  type InfoCE,
} from '@/lib/sheetConfiguracion'
import {
  buscarEstudiantes,
  HOJA_BASICA,
  HOJA_PRIMERA_INFANCIA,
  leerEstudiante,
  listarEstudiantes,
  sheetEstudiantesConfigurado,
  type CoincidenciaFila,
} from '@/lib/sheetEstudiantes'
import { useUiStore } from '@/stores/ui'

const ui = useUiStore()

/* Estilos compartidos de los campos (misma cara que Actualizar) */
const CLASE_CAMPO =
  'w-full rounded-lg border px-3 py-2 text-sm text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-primario focus:ring-2 focus:ring-primario/20'
const CLASE_SELECT = `${CLASE_CAMPO} max-w-64 bg-white`

/* ── Buscador en tiempo real (desde 3 letras, LAS DOS hojas a la vez) ── */
const LETRAS_MINIMAS = 3
const letras = ref('')
const buscando = ref(false)
const coincidencias = ref<CoincidenciaFila[]>([])
const errorBusqueda = ref('')
const hojaFallada = ref('')

let temporizador: ReturnType<typeof setTimeout> | undefined
watch(letras, (valor) => {
  if (temporizador) clearTimeout(temporizador)
  coincidencias.value = []
  errorBusqueda.value = ''
  hojaFallada.value = ''
  const limpio = valor.trim()
  if (limpio.length < LETRAS_MINIMAS) return
  temporizador = setTimeout(() => void buscar(), 350)
})

async function buscar(): Promise<void> {
  const consulta = letras.value.trim()
  if (consulta.length < LETRAS_MINIMAS) return
  buscando.value = true
  errorBusqueda.value = ''
  hojaFallada.value = ''
  try {
    const [pi, basica] = await Promise.allSettled([
      buscarEstudiantes(HOJA_PRIMERA_INFANCIA, consulta),
      buscarEstudiantes(HOJA_BASICA, consulta),
    ])
    if (letras.value.trim() !== consulta) return /* tarde: ya se busca otra cosa */
    const encontradas: CoincidenciaFila[] = []
    const hojasFalladas: string[] = []
    let razon: unknown = null
    if (pi.status === 'fulfilled') encontradas.push(...pi.value)
    else {
      hojasFalladas.push(HOJA_PRIMERA_INFANCIA)
      if (razon === null) razon = pi.reason
    }
    if (basica.status === 'fulfilled') encontradas.push(...basica.value)
    else {
      hojasFalladas.push(HOJA_BASICA)
      if (razon === null) razon = basica.reason
    }
    encontradas.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
    coincidencias.value = encontradas
    hojaFallada.value = hojasFalladas.join(' y ')
    if (hojasFalladas.length === 2) {
      errorBusqueda.value = `No se pudo buscar en el Sheet: ${
        razon instanceof Error ? razon.message : 'error desconocido'
      }`
    } else if (encontradas.length === 0 && hojasFalladas.length === 1) {
      errorBusqueda.value = `Nadie coincide con esas letras, y la hoja "${hojaFallada.value}" no respondió. Prueba de nuevo.`
    } else if (encontradas.length === 0) {
      errorBusqueda.value = 'Nadie coincide con esas letras. Prueba con otras.'
    }
  } finally {
    buscando.value = false
  }
}

/* ── La información del centro (Parte 1 de la matrícula): se lee UNA vez
   por recarga; si no está configurada, sus respuestas quedan EN BLANCO ── */
const centro = ref<InfoCE>({ ...INFO_CE_VACIA })
const centroLeido = ref(false)

async function asegurarCentro(): Promise<void> {
  if (centroLeido.value) return
  centroLeido.value = true
  if (!sheetConfiguracionConfigurado) return
  try {
    centro.value = infoCEGuardada() ?? (await leerInfoCE())
  } catch (e) {
    ui.notificar('precaucion', `No se pudo leer la información del centro: ${(e as Error).message}`)
  }
}

/* ── Elegir estudiante: leer SU fila y construir la ficha ── */
const ficha = ref<FichaMatricula | null>(null)

async function elegirEstudiante(coincidencia: CoincidenciaFila): Promise<void> {
  ui.iniciarCarga('Preparando la ficha…')
  try {
    const filaLeida = await leerEstudiante(coincidencia.hoja, coincidencia.fila)
    await asegurarCentro()
    ficha.value = construirFicha(nivelDeHoja(coincidencia.hoja), filaLeida, centro.value)
    letras.value = ''
    coincidencias.value = []
    errorBusqueda.value = ''
    hojaFallada.value = ''
  } catch (e) {
    ui.notificar('error', `No se pudo leer la matrícula: ${(e as Error).message}`)
  } finally {
    ui.terminarCarga()
  }
}

/* Volver al buscador (la ficha es solo lectura: nada que guardar) */
function buscarOtro(): void {
  ficha.value = null
  letras.value = ''
  coincidencias.value = []
  errorBusqueda.value = ''
  hojaFallada.value = ''
}

/* ── Descargar el PDF de la ficha mostrada ── */
async function descargarFicha(): Promise<void> {
  if (!ficha.value) return
  ui.iniciarCarga('Generando el PDF…')
  try {
    const archivo = `ficha-${slugDe(ficha.value.grado || 'estudiante')}-${slugDe(ficha.value.nombre || 'matricula')}.pdf`
    await descargarFichasPdf([ficha.value], archivo)
    ui.notificar('exito', `Ficha descargada: ${archivo}`)
  } catch (e) {
    ui.notificar('error', `No se pudo generar el PDF: ${(e as Error).message}`)
  } finally {
    ui.terminarCarga()
  }
}

/* ── DESCARGAR POR GRADO (sin estudiante elegido): la ficha de CADA
   estudiante matriculado en el grado elegido, en un solo PDF ── */
const gradoElegido = ref('')

/* La hoja del grado: Primero hacia abajo vive en "primera infancia" y de
   Segundo en adelante en "basica" (mismo corte que Matricular) */
const hojaDelGrado = computed(() => {
  const nivel: NivelEstudiante | null = nivelDeGrado(gradoElegido.value)
  return nivel ? hojaDeNivel(nivel) : null
})

async function descargarGrado(): Promise<void> {
  if (!gradoElegido.value) {
    ui.notificar('precaucion', 'Elige el grado para descargar sus fichas.')
    return
  }
  const hoja = hojaDelGrado.value
  if (!hoja) {
    ui.notificar('precaucion', 'El grado elegido no se reconoce.')
    return
  }
  ui.iniciarCarga('Buscando los estudiantes del grado…')
  try {
    const filas = await listarEstudiantes(hoja, gradoElegido.value)
    if (filas.length === 0) {
      ui.notificar('precaucion', `No hay estudiantes matriculados en ${gradoElegido.value}.`)
      return
    }
    /* La carga es un CONTADOR: la fase de búsqueda ya abrió la suya, hay que
       cerrarla antes de abrir la de la generación (si no, la capa se queda
       pegada en pantalla aunque el PDF ya se haya descargado) */
    ui.terminarCarga()
    ui.iniciarCarga(`Generando ${filas.length} ficha(s)…`)
    const fichasDelGrado = filas.map((filaEstudiante) =>
      construirFicha(nivelDeHoja(hoja), filaEstudiante.datos, centro.value),
    )
    const archivo = `fichas-${slugDe(gradoElegido.value)}.pdf`
    await descargarFichasPdf(fichasDelGrado, archivo)
    ui.notificar(
      'exito',
      `${filas.length} ficha(s) de ${gradoElegido.value} descargadas: ${archivo}`,
    )
  } catch (e) {
    ui.notificar('error', `No se pudo generar el PDF del grado: ${(e as Error).message}`)
  } finally {
    ui.terminarCarga()
  }
}

/* La ficha ya se construyó al elegir: si el centro llegó DESPUÉS (caché
   del módulo), la ficha se reconstruye con él */
onMounted(() => {
  const guardada = infoCEGuardada()
  if (guardada) {
    centro.value = { ...guardada }
    centroLeido.value = true
  }
})
</script>

<template>
  <section class="space-y-4">
    <!-- ══ Sin estudiante elegido: buscador + descargar por grado ══ -->
    <div v-if="!ficha" class="space-y-4">
      <header>
        <h2 class="text-2xl font-bold">Fichas de matrícula</h2>
        <p class="text-slate-500">
          Busca al estudiante para ver su ficha completa, o descarga por grado las fichas de todos
          sus matriculados.
        </p>
      </header>
      <div
        v-if="!sheetEstudiantesConfigurado"
        class="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"
      >
        Falta configurar la URL del Sheet de estudiantes
        <span class="font-semibold">VITE_SHEET_ESTUDIANTES_URL</span> para poder buscar y leer
        matrículas.
      </div>
      <template v-else>
        <div class="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
          <label for="f-buscar" class="text-xs font-semibold text-slate-600">
            Estudiante <span class="text-red-500">*</span>
          </label>
          <input
            id="f-buscar"
            v-model="letras"
            type="text"
            autocomplete="off"
            placeholder="Escribe 3 o más letras del nombre o apellido…"
            :class="CLASE_CAMPO"
          />
          <p class="mt-1 text-xs text-slate-400">
            La búsqueda recorre LAS DOS hojas del libro (primera infancia y básica) y arranca a
            partir de {{ LETRAS_MINIMAS }} letras.
          </p>
        </div>

        <div v-if="buscando" class="text-sm text-slate-500">Buscando…</div>
        <p v-else-if="errorBusqueda" class="text-sm text-amber-700">{{ errorBusqueda }}</p>
        <p v-else-if="hojaFallada" class="text-sm text-amber-700">
          La hoja "{{ hojaFallada }}" no respondió: los resultados pueden estar incompletos.
        </p>
        <p
          v-else-if="letras.length > 0 && letras.trim().length < LETRAS_MINIMAS"
          class="text-xs text-slate-400"
        >
          Escribe al menos {{ LETRAS_MINIMAS }} letras para que empiece la búsqueda.
        </p>

        <div v-if="coincidencias.length > 0" class="space-y-2">
          <p class="text-xs font-semibold text-slate-500">
            {{ coincidencias.length }} coincidencia{{ coincidencias.length === 1 ? '' : 's' }} —
            haz click para ver su ficha:
          </p>
          <button
            v-for="coincidencia in coincidencias"
            :key="`${coincidencia.hoja}-${coincidencia.fila}`"
            type="button"
            class="flex w-full items-start justify-between gap-3 rounded-lg border border-slate-300 bg-white px-4 py-3 text-left transition-colors hover:border-primario hover:bg-primario-suave/40"
            @click="elegirEstudiante(coincidencia)"
          >
            <span>
              <p class="text-sm font-bold text-slate-900">{{ coincidencia.nombre }}</p>
              <p class="mt-0.5 text-xs text-slate-500">
                NIE {{ coincidencia.nie || '—' }} · Grado {{ coincidencia.grado || '—' }} · fila
                {{ coincidencia.fila }} de "{{ coincidencia.hoja }}"
              </p>
            </span>
            <span
              class="shrink-0 rounded-full bg-primario-suave px-2 py-0.5 text-xs font-semibold text-primario"
            >
              {{ nombreNivel(nivelDeHoja(coincidencia.hoja)) }}
            </span>
          </button>
        </div>

        <!-- Descargar por grado: todas las fichas del grado elegido -->
        <div class="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
          <p class="text-xs font-semibold uppercase tracking-wide text-primario">
            Descargar por grado
          </p>
          <p class="mt-1 text-xs text-slate-500">
            Genera un PDF con la ficha de cada estudiante matriculado en el grado elegido (una
            ficha por página). Primera Infancia hasta Primero; Educación Básica de Segundo en
            adelante.
          </p>
          <div class="mt-3 flex flex-wrap items-center gap-2">
            <select v-model="gradoElegido" :class="CLASE_SELECT" aria-label="Grado de la ficha">
              <option value="" disabled>Elija el grado…</option>
              <option v-for="g in GRADOS" :key="g.id" :value="g.nombre">{{ g.nombre }}</option>
            </select>
            <button
              type="button"
              class="flex items-center gap-2 rounded-lg bg-primario px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-primario-oscuro"
              @click="descargarGrado"
            >
              Descargar PDF del grado
            </button>
          </div>
        </div>
      </template>
    </div>

    <!-- ══ La ficha mostrada (visual de PDF) ══ -->
    <template v-else>
      <div
        class="sticky top-0 z-10 -mx-3 flex flex-wrap items-center justify-between gap-2 bg-white px-3 py-2 md:-mx-4 md:px-4"
      >
        <p class="text-sm font-bold text-slate-900">
          Ficha de matrícula · {{ ficha.nombre || 'estudiante' }}
        </p>
        <div class="flex shrink-0 items-center gap-2">
          <button
            type="button"
            class="flex items-center gap-2 rounded-lg bg-primario px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-primario-oscuro"
            @click="descargarFicha"
          >
            Descargar PDF
          </button>
          <button
            type="button"
            class="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-50"
            @click="buscarOtro"
          >
            Buscar otro estudiante
          </button>
        </div>
      </div>

      <article
        class="mx-auto w-full max-w-[794px] rounded-lg border border-slate-200 bg-white p-6 shadow-sm sm:p-9"
      >
        <h2 class="text-center text-xl font-bold text-slate-900">{{ ficha.titulo }}</h2>
        <p class="mt-0.5 text-center text-sm text-slate-500">{{ ficha.subtitulo }}</p>

        <!-- Resumen del estudiante -->
        <div
          class="mt-4 grid grid-cols-1 gap-x-8 gap-y-2 border-b-2 border-slate-900 pb-2 sm:grid-cols-[2fr_1fr_1fr]"
        >
          <div>
            <p class="text-[10px] font-bold uppercase tracking-wide text-slate-400">
              Nombre completo del estudiante
            </p>
            <p class="text-sm font-bold text-slate-900">{{ ficha.nombre || '\u00A0' }}</p>
          </div>
          <div>
            <p class="text-[10px] font-bold uppercase tracking-wide text-slate-400">NIE</p>
            <p class="text-sm text-slate-900">{{ ficha.nie || '\u00A0' }}</p>
          </div>
          <div>
            <p class="text-[10px] font-bold uppercase tracking-wide text-slate-400">
              Grado que cursa
            </p>
            <p class="text-sm text-slate-900">{{ ficha.grado || '\u00A0' }}</p>
          </div>
        </div>

        <!-- Las secciones: Parte 1 del centro + las partes de la matrícula -->
        <section
          v-for="(seccion, indice) in ficha.secciones"
          :key="`${seccion.etiqueta}-${indice}`"
          class="mt-4"
        >
          <div class="rounded bg-indigo-50 px-2.5 py-1.5">
            <p class="text-xs font-bold text-indigo-800">
              {{ seccion.etiqueta }} · {{ seccion.titulo }}
            </p>
          </div>
          <div class="mt-2 grid grid-cols-1 gap-x-8 sm:grid-cols-2">
            <template v-for="(campo, i) in seccion.campos" :key="`${indice}-${i}`">
              <div :class="campo.completo ? 'sm:col-span-2' : ''">
                <p class="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                  {{ campo.etiqueta }}
                </p>
                <p class="border-b border-slate-200 pb-1 text-sm text-slate-900">
                  {{ campo.valor || '\u00A0' }}
                </p>
              </div>
            </template>
          </div>
        </section>
      </article>
    </template>
  </section>
</template>
