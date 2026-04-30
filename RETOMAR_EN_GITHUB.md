# Retomar en GitHub / otro PC

Contexto breve:

- Se intento configurar acceso remoto al PC `isaac` por RDP usando Tailscale.
- IP Tailscale del portatil autorizado: `100.111.160.102`.
- IP Tailscale que aparecia para `isaac`: `100.78.32.107`.
- RDP no llego a funcionar de forma fiable, asi que se decidio abandonar esta ruta local y retomar el trabajo desde GitHub/otro PC.

Estado dejado en este PC:

- RDP desactivado de nuevo.
- Reglas de firewall de `RemoteDesktop-*` desactivadas.
- Regla personalizada `RDP solo desde mi portatil por Tailscale` eliminada.
- Tailscale desinstalado si el desinstalador silencioso estaba disponible.
- Plan de energia en uso local: pantalla enchufado a 10 min, sin suspension automatica enchufado.

Notas para continuar:

- Esta carpeta no contiene un directorio `.git` en este equipo. Para llevarla a GitHub, inicializa un repo o copia el contenido sobre el repo remoto correspondiente.
- Revisa `.env` antes de subir nada. No debe subirse a GitHub si contiene claves o secretos.
- `node_modules`, `outputs` y `tmp` suelen ser artefactos locales; no conviene subirlos salvo que haya una razon concreta.

Comandos sugeridos en el otro PC, dentro del repo correcto:

```powershell
npm install
npm run dev
```

Si necesitas crear el repo desde esta carpeta:

```powershell
git init
git add README.md package.json package-lock.json src public config docs scripts assets voice-presets .env.example RETOMAR_EN_GITHUB.md
git commit -m "Prepare Mama Sage project handoff"
```
