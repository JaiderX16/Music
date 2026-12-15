# Prompt: migrar un proyecto a glisse (lavado de cara Liquid Glass)

> Copia todo lo que está debajo de la línea y pégalo a cualquier agente de código (Claude Code, Codex, Cursor…) abierto en la carpeta del proyecto a migrar. Cambia solo lo que está entre `<…>`.

---

## Tu tarea

Migra la interfaz de este proyecto a **glisse**, mi librería de componentes React estilo Liquid Glass de Apple (iOS 26 / macOS Tahoe). El objetivo es un **lavado de cara visual**: cada control pasa a su componente glisse equivalente. **No cambies** la lógica, los datos, las rutas, las llamadas a APIs ni los textos.

- Proyecto: `<nombre del proyecto>`
- Pantallas por las que empezar (si no digo nada, empieza por la principal): `<lista o "todas">`
- Idioma de la UI: mantén el que ya tiene el proyecto.

## 1. Qué es glisse y de dónde sale

- Uso **mi fork**: https://github.com/JaiderX16/Liquid.git. Está basado en `glisse` 1.0.2 (de 0kzh) y le cambié tamaños y medidas. **No instales `glisse` desde npm**: ese no tiene mis cambios.
- El código de glisse va **dentro del proyecto**, en una carpeta `glisse/`, y se importa desde su código fuente, no desde un paquete compilado. Así se hizo en mi proyecto Habits, y cualquier ajuste de estilo que haga en glisse se ve al instante en toda la app.
- Los estilos entran solos al importar cualquier componente. No hace falta importar CSS, ni un provider, ni un plugin de Tailwind.

## 2. Instalación (hazla primero)

1. Clona el fork en la raíz del proyecto y quítale el `.git`, para que quede como una carpeta normal del repo:
   ```sh
   git clone https://github.com/JaiderX16/Liquid.git glisse
   rm -rf glisse/.git
   ```
2. **No** corras `npm install` dentro de `glisse/`. Si existiera `glisse/node_modules`, habría dos copias de React y los hooks se rompen.
3. Importa desde el código fuente, con la ruta relativa que corresponda:
   ```tsx
   import { Button, Sheet, SegmentedControl } from '../glisse/src';
   ```
4. Evita las dos copias de React también en la configuración:
   - **Vite:** en `vite.config.ts` agrega `resolve: { dedupe: ['react', 'react-dom'] }`.
   - **Next.js:** agrega `glisse` a `transpilePackages`, o un alias a `glisse/src`. Los archivos que usen estado de glisse (`useState` para `open` o `value`) llevan `"use client"`. Importa `glisse/src/styles.css` una vez en el layout raíz para que los estilos estén desde el primer pintado.
   - **Otro bundler:** que compile TS/TSX desde `glisse/src` y deduplique React.
5. Glisse necesita React 18 o superior. Si el proyecto no es React, **para y avísame**.
6. Comprueba que compila (`npm run build` y el typecheck si existe) **antes** de migrar nada.

## 3. Lee esto antes de escribir código

Lee completos estos archivos del fork; son las reglas de la librería:

- `glisse/skills/glisse/SKILL.md`: principios, reglas críticas, qué componente usar y la guía para convertir una UI existente.
- `glisse/skills/glisse/components.md`: props, items y partes de cada componente.
- `glisse/skills/glisse/theming.md`: las variables `--lg-*`, el modo oscuro y la accesibilidad.
- `glisse/skills/glisse/rules/glass.md`, `composition.md`, `styling.md` y `accessibility.md`.
- Para ver ejemplos reales, usa los que trae el fork (por ejemplo `glisse/site/src/examples/sidebar.tsx`).

Las reglas de esos archivos se cumplen siempre. Lo más importante:

- **No existe `onChange`.** Los controles usan `onValueChange`, `onCheckedChange` u `onOpenChange`, y reciben el valor nuevo, no un evento.
- **Un control controlado lleva `value` junto con su handler.** Uno no controlado lleva solo `defaultValue`. Nunca `value` sin handler.
- **Las opciones van como datos** (`items`), no como componentes hijos: `TabBar`, `SegmentedControl`, `Menu`, `Select`, `Toolbar`, `RadioGroup`, `Combobox`.
- **Botones:**
  - `variant="filled"` solo para la acción principal de cada vista.
  - `destructive` para borrar.
  - `loading` en lugar de un spinner hecho a mano.
  - Botón con solo icono: `icon` más `aria-label`.
- **Overlays:**
  - Una pregunta: `Dialog`.
  - Un formulario o panel: `Modal`.
  - Un panel desde abajo: `Sheet`.
  - Nunca les pongas `z-index` ni los metas en un portal.
- **`Menu` crece desde su botón.** Ningún contenedor que lo envuelva puede tener `overflow: hidden`.
- **El vidrio necesita algo detrás:** contenido, imagen o un fondo con color. Marca las imágenes o videos de fondo con `data-glisse-backdrop=""`.
- **No envuelvas controles en `Glass`:** ya son de vidrio. `Glass` es solo para tarjetas o superficies que no cubre ningún otro componente.
- **Iconos:** pásalos por `icon`, con `stroke` o `fill` en `currentColor`, sin tamaño ni color.
- **Colores:** el color de acento se cambia con `--lg-fill` o `tint`. Nunca pongas `background` a mano sobre el vidrio.
- **Modo oscuro:** usa `data-theme="dark"` o `"light"` en un elemento padre. No uses clases `dark:` sobre los componentes. Si la app ya alterna una clase `dark`, refléjala también en `data-theme`.
- **Accesibilidad:**
  - Todo control sin texto visible lleva `aria-label`.
  - `Sheet` lleva `title` o `aria-label`.
  - `Dialog` y `Modal` llevan `title`.
- **No agregues tus propias reglas** de `prefers-reduced-motion` o de transparencia: glisse ya las maneja.

## 4. Reglas de la casa (prevalecen sobre la skill)

### 4.1 Regla de radios concéntricos: siempre, sin excepción

**radio exterior = radio interior + separación** (y al revés: radio interior = radio exterior − separación).

Se aplica a **toda** forma redondeada dentro de otra: panel y filas, fila y avatar, panel y botón de esquina, tarjeta y contenido.

Calcula la separación a partir de los radios y verifícala midiendo. Ejemplos reales de Habits:
- Fila de 44px (radio 22) con 16px de separación al panel → el panel tiene radio **38**.
- Botón circular de 36px (radio 18) en la esquina de ese panel → va a **20px** de cada borde (38 − 18).
- Avatar de 30px (radio 15) dentro de una fila de 44px (radio 22) → va a **7px** del borde de la fila (22 − 15).

### 4.2 Medidas

| Elemento | Medida |
| --- | --- |
| Controles estándar (SegmentedControl, Input `size="lg"`, opciones de Menu y filas del Sidebar) | **44px**, completamente redondos (radio = alto / 2) |
| Botones principales, botones de Dialog y Modal, botones sueltos del header | **48px** |
| Separación de paneles flotantes al borde de la ventana | **16px** |
| Separación del contenido dentro de un panel | **16px** |

- Nunca fijes alturas a mano en la app (`height`, `h-12`…). Usa `size`.
- Si una medida está mal **para toda la app**, corrígela en glisse (`glisse/src/styles.css` o el componente), no con un parche en la app.
- Si es un ajuste de una sola pantalla, ponlo en la app.

### 4.3 Navegación

**PC (1024px o más):** `Sidebar` de glisse dentro de `SidebarProvider`.

```tsx
<SidebarProvider breakpoint={1024} className="app-shell" style={{ '--lg-sidebar-inset': '16px' } as React.CSSProperties}>
  <Sidebar aria-label="Navegación principal" value={view} onValueChange={setView}>
    <SidebarHeader>
      <div className="flex items-center justify-between">
        <span>Nombre de la app</span>
        <SidebarTrigger aria-label="Mostrar u ocultar barra lateral" />
      </div>
    </SidebarHeader>
    <SidebarContent>…grupos y filas con icono + <span>etiqueta</span>…</SidebarContent>
    <SidebarFooter>…fila con avatar (foto del usuario o su inicial) + nombre, que abre la cuenta o los ajustes…</SidebarFooter>
  </Sidebar>
  <SidebarInset>…contenido de la página…</SidebarInset>
</SidebarProvider>
```

- La fila del usuario en el footer **no lleva `value`**, para que no quede marcada como seleccionada: solo se resalta con hover y navega con `onClick`.
- En PC, oculta el botón de cuenta del header (`lg:hidden`): esa función la cumple la fila del usuario.

**Tablet y móvil (menos de 1024px):** `TabBar` fija abajo, con los mismos `items` que el sidebar, y el sidebar oculto con CSS:

```css
@media (width < 1024px) { .app-shell > .lg-sidebar { display: none; } }
```

### 4.4 Errores que ya cometimos (no los repitas)

- **Variables `--lg-*` en un elemento de glisse:** van con `style`, no con una clase de Tailwind como `[--lg-sidebar-inset:16px]`. Los estilos de glisse se insertan después y ganan.
- **`SidebarInset` ya es un `<main>`.** El contenido de adentro debe ser un `<div>`, no otro `<main>`.
- **Un `Sidebar` sin `SidebarProvider` no tiene botón de ocultar** y no se adapta al ancho. Úsalo siempre dentro del provider.
- **En modo oscuro sobre fondo negro, el vidrio casi no se ve.** Dale a la página algo detrás o usa las superficies de la app.

## 5. Cómo trabajar

1. **Reconoce el proyecto** y dame un resumen corto antes de tocar nada:
   - stack y estilos (Tailwind, CSS modules…);
   - kit de UI actual (shadcn, MUI, propio…);
   - componentes propios y su uso;
   - router y modo oscuro.
2. **Arma la tabla de equivalencias** de este proyecto usando la de `SKILL.md` ("Converting an existing UI"). Lo que glisse no tiene (Textarea, Table, Tooltip, Popover, Accordion, selector de fechas) se queda con el componente del proyecto, puesto sobre `Glass` si debe verse de vidrio.
3. **Migra una pantalla a la vez:**
   - Cambia cada control por su equivalente glisse, conservando su estado, handlers, etiquetas y `aria-*`.
   - Renombra los handlers: `onChange` pasa a `onValueChange` u `onCheckedChange`.
   - Pasa las listas de opciones a `items`.
   - Borra lo que glisse ya hace: clases y variantes viejas, `backdrop-filter` y blur hechos a mano, spinners dentro de botones, `z-index` de overlays, `dark:` sobre los componentes.
4. **Después de cada pantalla:**
   - `build` y typecheck sin errores.
   - Revísala en el navegador a **375px, 768px y 1440px**, en modo claro y oscuro.
   - **Mide, no supongas:** con `getBoundingClientRect()` y `getComputedStyle()`, comprueba alturas (44/48), separaciones (16) y radios concéntricos.
   - Toma una captura de cada ancho como prueba.
5. **Si cambias algo dentro de `glisse/`,** avísame qué y por qué. Ese cambio también debe ir a mi repo Liquid, pero **solo después de que yo diga que sí**:
   - Clona `https://github.com/JaiderX16/Liquid.git` en una carpeta temporal.
   - Compara con `diff -rq --strip-trailing-cr` contra la carpeta `glisse/src` del proyecto. Las diferencias que solo son finales de línea no cuentan.
   - Copia solo los archivos con cambios reales.
   - Haz un commit que explique cada medida y súbelo a `main`.
6. **No hagas commit ni push** del proyecto sin mi permiso. No subas `.env` ni secretos.

## 6. Cuándo está terminado

- Todas las pantallas pedidas usan componentes glisse. No queda ningún componente del kit viejo, salvo los que glisse no tiene, y esos están listados.
- Se cumplen las reglas de la skill y las de la casa, sobre todo los radios concéntricos, que medí.
- La app compila, el typecheck pasa y probé cada pantalla en móvil, tablet y PC, en modo claro y oscuro.
- **Reporte final, corto, en español:**
  - qué pantallas migré;
  - qué quedó sin migrar y por qué;
  - qué cambié dentro de `glisse/`;
  - qué no pude verificar.
