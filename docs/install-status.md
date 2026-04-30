# Install Status

## Ready

- Node.js is available.
- ffmpeg and ffprobe are available.
- Git is available.
- Mama Sage avatar asset is copied to `assets/mama-sage-base.jpeg`.
- Voice ID is configured as `Y6VFMRVOvGuC66a0L0W5`.
- Video generation with static avatar, ElevenLabs voice, and burned subtitles is ready once `.env` contains a real `ELEVENLABS_API_KEY`.

## SadTalker CPU

SadTalker was cloned into:

```text
tools\SadTalker
```

The dependency installation failed because the machine only has Python 3.12, while SadTalker depends on older packages such as `numpy==1.23.4`.

The automatic local Python 3.10 installer downloaded correctly, but Windows Installer did not finish creating `python.exe` in the requested local folder. If this persists, install Python 3.10 manually and run:

```powershell
.\scripts\install-sadtalker-cpu.ps1 -PythonExe "C:\Path\To\Python310\python.exe"
```

After SadTalker dependencies and checkpoints are installed, set:

```env
AVATAR_ENGINE=sadtalker
AVATAR_COMMAND=powershell -ExecutionPolicy Bypass -File scripts/sadtalker-adapter.ps1 -Image {image} -Audio {audio} -Out {out} -Workdir {workdir}
```
