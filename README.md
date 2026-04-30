# Mama Sage Avatar Video

Herramienta local para crear videos de avatar desde:

- un guion de texto,
- una imagen inicial del avatar o keyframes por escena,
- una voz de ElevenLabs,
- y un motor local de montaje cinematografico, animacion o lip-sync.

La herramienta divide guiones largos en segmentos, genera un audio por segmento y monta un video vertical con `ffmpeg`. Para maxima calidad visual, usa el modo `cinematic`: genera una imagen/keyframe por segmento con Nano Banana u otro generador de imagen, y Mama Sage la convierte en video con movimiento de camara local.

## Coste

La parte visual esta pensada para coste `0` en servicios externos si usas un motor local como SadTalker, MuseTalk o Wav2Lip. El coste variable principal es ElevenLabs:

- Flash/Turbo TTS API: `$0.05 / 1K caracteres`.
- Multilingual v2/v3 TTS API: `$0.10 / 1K caracteres`.

Ejemplo: un guion de 5.000 caracteres cuesta aprox. `$0.25` con Flash/Turbo o `$0.50` con Multilingual/v3, sin contar suscripciones, impuestos ni posibles cambios de precio.

Fuente consultada el 2026-04-29: https://elevenlabs.io/pricing/api

## Requisitos

- Node.js 20 o superior.
- `ffmpeg` y `ffprobe` disponibles en PATH.
- Un motor local de animacion/lip-sync. Recomendado para coste bajo:
  - SadTalker: imagen + audio -> video.
  - MuseTalk: video/imagen preparada + audio -> video.
  - Wav2Lip: video base + audio -> video con buena sincronizacion labial.

## Configuracion

1. Copia `.env.example` a `.env`.
2. Rellena `ELEVENLABS_API_KEY` y `ELEVENLABS_VOICE_ID`.
3. Deja `VOICE_PRESET=mama_celestine` para usar el ajuste recomendado.
4. Define `AVATAR_COMMAND` con el comando de tu motor local.

No pegues la API key en guiones ni comandos. Ponla solo en `.env`, que esta ignorado por git.

## Voz Mama Celestine

El preset incluido usa:

- Modelo: `eleven_multilingual_v2`.
- Stability: `0.62`.
- Similarity Boost: `0.78`.
- Style: `0.40`.
- Speaker Boost: `true`.

El prompt para crear la voz desde Voice Design esta en:

```bash
voice-presets/mama-celestine.txt
```

Puedes usar pausas SSML dentro del guion:

```xml
<break time="0.8s"/>
<break time="1.2s"/>
<break time="1.5s"/>
```

Para evitar cortes raros dentro de etiquetas SSML, cuando un parrafo contiene `<...>` se conserva como unidad siempre que no supere `MAX_SEGMENT_CHARS`.

El comando recibe tokens que se sustituyen automaticamente:

```bash
{image}    imagen de entrada del segmento
{audio}    audio generado
{out}      video de salida esperado
{text}     texto del segmento en un archivo .txt
{segment}  numero de segmento
{workdir}  carpeta temporal del segmento
```

## Uso

Estimar coste:

```bash
npm run estimate -- ./guion.txt eleven_flash_v2_5
```

Generar video usando los defaults de Mama Sage:

```bash
npm run video -- ./guion.txt
```

Generar prompts de storyboard para Nano Banana u otro generador de imagen:

```bash
npm run storyboard -- ./guion.txt
```

Generar automaticamente las imagenes de escena con Nano Banana/Gemini:

```bash
npm run generate-scenes -- ./guion.txt
```

Guarda las imagenes generadas como `scene-001.png`, `scene-002.png`, etc. en `assets/scenes/<nombre-del-guion>/`.

Generar video sobreescribiendo avatar o salida:

```bash
npm run generate -- ./guion.txt ./avatar.png ./outputs/final.mp4
```

Opciones utiles:

```bash
--voice VOICE_ID
--model eleven_multilingual_v2
--preset mama_celestine
--max-chars 2500
--stability 0.62
--similarity 0.78
--style 0.40
--speaker-boost true
--engine custom
--scene-dir assets/scenes/guion-01
--subtitles false
--keep
```

## Flujo "solo guion"

Una vez tengas `.env` configurado, el flujo diario es:

```bash
npm run video -- ./guion.txt
```

La herramienta usa por defecto:

- Voz `Y6VFMRVOvGuC66a0L0W5`.
- Avatar `assets/mama-sage-base.jpeg`.
- Salida en `outputs/<nombre-del-guion>.mp4`.
- Video vertical final `1080x1920`.
- Subtitulos desactivados por defecto para que puedas hacerlos manualmente.

Guia completa de uso:

```bash
docs/usage-guide.md
```

Guia para subir a GitHub y probar en un ordenador con RTX 4060:

```bash
docs/github-gpu-setup.md
```

Si `AVATAR_COMMAND` esta vacio, genera un video estatico vertical con la imagen, voz y subtitulos. Para lip-sync real, configura un motor local gratuito como SadTalker, MuseTalk o Wav2Lip en `AVATAR_COMMAND`.

Ejemplo conceptual para SadTalker:

```bash
AVATAR_ENGINE=sadtalker
AVATAR_COMMAND=python SadTalker/inference.py --driven_audio {audio} --source_image {image} --result_dir {workdir}
```

El comando exacto puede variar segun la version instalada del motor. La herramienta espera que el motor deje el resultado final en `{out}`; si el motor usa otra ruta, lo ideal es envolverlo en un pequeno script adaptador.

## Estrategia recomendada

Para maxima calidad:

1. Ejecuta `npm run storyboard -- ./Guiones/guion-01.txt`.
2. Ejecuta `npm run generate-scenes -- ./Guiones/guion-01.txt`, o genera cada keyframe manualmente y guarda las imagenes en `assets/scenes/guion-01/`.
3. Usa `AVATAR_ENGINE=cinematic` para montar el video con movimiento local, sin los gestos faciales raros de SadTalker.
4. Usa SadTalker solo para primeros planos donde sea mas importante la sincronizacion de labios que manos/entorno.
5. Revisa el master final antes de regenerar voz; si solo cambia la imagen, conviene reutilizar audio desde `tmp/` o montar escenas aparte.

Para el menor coste:

1. Usa `eleven_multilingual_v2` para Mama Celestine cuando mezcles ingles y espanol.
2. Baja a `eleven_flash_v2_5` si el coste importa mas que la textura de voz.
3. Manten la animacion en local con SadTalker/MuseTalk/Wav2Lip.
4. Divide por frases/parrafos para evitar regenerar todo si un tramo falla.
5. Deja que la herramienta use el ultimo frame de cada segmento como imagen inicial del siguiente.
