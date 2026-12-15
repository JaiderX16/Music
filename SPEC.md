# Music

## Interfaz

- React + TypeScript, Tailwind CSS v4 y `lucide-react`.
- Usa **Glisse** (`glisse`) para superficies de cristal, botones y la navegación móvil. No uses `@memoria-labs/liquid-glass` ni sus APIs.
- Mantén los textos de la interfaz en español y la identidad visual neutra con acentos coral.
- En escritorio, conserva la barra lateral y los controles flotantes. En móvil, ofrece Inicio, Radio, Biblioteca y Buscar; el mini reproductor queda encima de la navegación.
- El reproductor expandido ocupa el viewport, cierra con Escape y evita que se desplace el contenido de fondo.
- Mantén controles accesibles: nombres para botones de icono, estados de toggle con `aria-pressed` y elementos interactivos semánticos.

## Tema

- `useTheme` controla la clase `dark`, `data-theme` para Glisse y el color del navegador.
- La preferencia nueva se guarda bajo `music-theme`; conserva lectura de `memoria-theme` para instalaciones anteriores.
- Si no hay una preferencia válida, sigue el tema del sistema.

## Biblioteca y audio

- Cada pista sigue el tipo `Track` de `src/types.ts`.
- Los archivos locales se guardan en IndexedDB mediante `src/lib/musicStorage.ts`; no uses `localStorage` para guardar audio.
- Al iniciar, restaura la biblioteca antes de permitir nuevas importaciones. Crea URLs de objeto para reproducir los `Blob` y revócalas cuando ya no se necesiten.
- Serializa las escrituras y eliminaciones locales para que una pista eliminada no reaparezca tras una recarga.
- Presenta los errores de almacenamiento en la interfaz. Acepta tipos MIME de audio y extensiones MP3 sin distinguir mayúsculas.
- Conserva los controles de reproducción, progreso, volumen, silencio, shuffle y repetición en `src/hooks/useAudioPlayer.ts`.

## Validación

- Ejecuta `npm run lint` y `npm run build`.
- No hagas commits como parte de una tarea, salvo que se solicite.
