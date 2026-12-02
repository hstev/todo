# Hoy

Lista de tareas del día, con medición de tiempo y archivo automático a medianoche. Todo vive en `localStorage`.

```bash
nvm use
npm install
npm run dev
```

Abre [http://localhost:5173](http://localhost:5173). Requiere Node 18 o superior.

- **Enter** crea una tarea desde la última fila
- Sin confirmar al borrar: van a **Eliminados** y se pueden restaurar
- **Play** abre la tarea en primer plano y cuenta el tiempo
- En **Ajustes**: nombre, reinicio diario y tema
- El icono de comentario en una tarea los muestra sin iniciar el contador
- Sin reinicio diario, **Hoy** agrupa las tareas por el día en que se crearon
- En **Datos**: historial por días, estados, comentarios, export JSON/PDF y botón para copiar el daily (ayer / hoy) al portapapeles

## Deploy

Cada push a `main` publica en GitHub Pages (`.github/workflows/pages.yml`). La primera vez: en GitHub, **Settings → Pages → Source: GitHub Actions**.
