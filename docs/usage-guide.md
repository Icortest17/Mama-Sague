# Mama Sage Video Tool - Guia de uso

## Donde abrir la terminal

Abre **PowerShell** o **CMD**. Recomiendo PowerShell porque los scripts de instalacion/adaptador estan preparados para Windows.

Ve a esta carpeta:

```powershell
cd "C:\Users\icort\Desktop\Isaac\Telkora\Appss\Mama Sage\Mama-Sage"
```

## Configuracion inicial

Edita el archivo `.env` en esa misma carpeta y rellena:

```env
ELEVENLABS_API_KEY=tu_api_key
ELEVENLABS_VOICE_ID=Y6VFMRVOvGuC66a0L0W5
```

No pongas comillas alrededor de la API key.

## Crear un video

Guarda tu guion como archivo `.txt`, por ejemplo:

```text
guiones\diabetes-remedio.txt
```

Luego ejecuta:

```powershell
npm run video -- ".\guiones\diabetes-remedio.txt"
```

La salida se creara automaticamente en:

```text
outputs\diabetes-remedio.mp4
```

## Estimar coste antes de generar

```powershell
npm run estimate -- ".\guiones\diabetes-remedio.txt"
```

Con `eleven_multilingual_v2`, el coste aproximado es:

```text
numero_de_caracteres / 1000 * 0.10 USD
```

Ejemplo: 3.000 caracteres cuesta aprox. 0.30 USD.

## Modo recomendado de maxima calidad

SadTalker solo mueve cara/labios sobre una imagen fija. Para obtener manos, entorno y variedad visual, usa `cinematic` con una imagen por escena:

```env
AVATAR_ENGINE=cinematic
SCENE_IMAGE_DIR=assets/scenes/guion-01
SUBTITLES=false
VIDEO_SIZE=1080x1920
```

Primero genera prompts:

```powershell
npm run storyboard -- ".\Guiones\guion-01.txt"
```

Luego genera las imagenes con Nano Banana:

```powershell
npm run generate-scenes -- ".\Guiones\guion-01.txt"
```

Tambien puedes usar Nano Banana u otro generador manualmente para crear `scene-001.png`, `scene-002.png`, etc. y guardarlas en:

```text
assets\scenes\guion-01\
```

Despues genera el video:

```powershell
npm run video -- ".\Guiones\guion-01.txt"
```

## Modo de mayor calidad sin GPU

Para animacion real del rostro sin GPU, usa SadTalker en CPU. Tardara mas, pero es la opcion mas directa desde una sola imagen.

SadTalker ya queda contemplado por la herramienta mediante `scripts\sadtalker-adapter.ps1`. Necesita Python 3.10 o 3.9; Python 3.12 no sirve bien para sus dependencias antiguas.

Instalacion recomendada:

1. Instala Python 3.10 de forma manual desde python.org si el instalador automatico no funciona en tu Windows.
2. Abre una PowerShell nueva.
3. Ejecuta:

```powershell
.\scripts\install-python310-local.ps1
.\scripts\install-sadtalker-cpu.ps1
```

Despues pon en `.env`:

```env
AVATAR_ENGINE=sadtalker
AVATAR_COMMAND=powershell -ExecutionPolicy Bypass -File scripts/sadtalker-adapter.ps1 -Image {image} -Audio {audio} -Out {out} -Workdir {workdir}
```

Luego vuelve a ejecutar:

```powershell
npm run video -- ".\guiones\diabetes-remedio.txt"
```

Si el instalador de Python se queda bloqueado por Windows Installer, instala Python 3.10 manualmente y despues ejecuta:

```powershell
.\scripts\install-sadtalker-cpu.ps1 -PythonExe "C:\Ruta\A\Python310\python.exe"
```

## Recomendaciones de guion

- Usa pausas con `<break time="0.8s"/>`, `<break time="1.2s"/>` o `<break time="1.5s"/>`.
- Evita prometer curas. Usa "ayuda", "apoya", "puede aliviar", "tradicionalmente se usa".
- Si hablas de medicacion, embarazo, diabetes, presion arterial, rinon o anticoagulantes, incluye una cautela medica.

## Comando rapido diario

```powershell
cd "C:\Users\icort\Desktop\Isaac\Telkora\Appss\Mama Sage\Mama-Sage"
npm run video -- ".\guiones\mi-guion.txt"
```
