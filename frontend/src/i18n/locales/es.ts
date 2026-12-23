const es = {
  skip: 'Saltar a la heladera',
  fridge: {
    heading: 'La heladera',
    region: 'Heladera completa. Flechas para desplazar, + y − para el zoom, 0 para ver todo.',
    loading: 'Cargando la heladera…',
    empty: 'La heladera está vacía… Nadie ha pegado una nota todavía.',
    retry: 'Reintentar',
  },
  capacity: {
    label: 'Capacidad de la heladera',
    count: '{{visible}} / {{capacity}} notas',
  },
  note: {
    blank: 'Nota',
    drawing: 'Nota con dibujo',
    stickers: 'Nota con stickers',
    drawingStickers: 'Nota con dibujo y stickers',
  },
  age: {
    now: 'ahora',
    minutes: 'hace {{n}} min',
    hours: 'hace {{n}} h',
    days: 'hace {{n}} d',
  },
  zoom: {
    group: 'Zoom',
    in: 'Acercar',
    out: 'Alejar',
    fit: 'Ver todo: la heladera completa',
    fitShort: 'Ver todo',
  },
  visitors: {
    file: 'visitantes.txt',
    counter: 'Visitantes de hoy: {{value}}',
    today: 'hoy',
    bench: 'Hecho con amor desde un banco del internet',
  },
  presence: '— personas en la cocina',
  newNote: 'Nota nueva',
  language: 'Idioma',
  errors: {
    invalid_note: 'La nota no es válida.',
    fridge_not_found: 'No encontramos esa heladera.',
    note_not_found: 'Esa nota ya no está en la heladera.',
    rate_limited: 'Demasiadas solicitudes seguidas. Vuelve a intentarlo en unos segundos.',
    rate_limited_in: 'Demasiadas solicitudes seguidas. Vuelve a intentarlo en {{seconds}} s.',
    text_rejected: 'Ese texto no se puede publicar. Prueba con otras palabras.',
    past_view_read_only: 'Estás viendo un recuerdo: ahí no se pueden pegar notas.',
    network: 'No pudimos conectar con el servidor. Revisa tu conexión.',
    unknown: 'Algo salió mal. Inténtalo de nuevo.',
  },
}

export default es
