/** Paisa → "Rs 2,500". Money is stored in paisa everywhere (see ORACLE_HANDOFF). */
export const formatPrice = (paisa: number) =>
  paisa === 0 ? 'Free' : 'Rs ' + Math.round(paisa / 100).toLocaleString('en-PK')

export const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-PK', { weekday: 'short', day: 'numeric', month: 'short' })

export const formatTime = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-PK', { hour: 'numeric', minute: '2-digit' })
