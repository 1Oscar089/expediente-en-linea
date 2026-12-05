/* Declaraciones de pdfmake para el cargador perezoso (lib/fichaPdf.ts).
   El paquete no publica tipos de sus archivos build/, así que se declaran
   SOLO las piezas que la app usa. */

declare module 'pdfmake/build/pdfmake.js' {
  const pdfMake: {
    vfs: unknown
    fonts: unknown
    createPdf: (documento: unknown) => {
      download: (nombre?: string, cb?: () => void) => void
      getBase64: (cb: (base64: string) => void) => void
    }
  }
  export default pdfMake
}

declare module 'pdfmake/build/vfs_fonts.js' {
  /* El módulo exporta el mapa de fuentes {archivo: base64} */
  const vfs: Record<string, string>
  export default vfs
}
