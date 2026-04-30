# GitHub + RTX 4060 Setup

## What goes to GitHub

Commit the project code, prompts, config, avatar image, and guion files.

Do not commit:

- `.env`
- `tools/`
- `outputs/`
- `tmp/`
- `node_modules/`

These are already covered by `.gitignore`.

## Push From This Computer

From PowerShell in:

```powershell
cd "C:\Users\icort\Desktop\Isaac\Apps Antigravity-Claude\Mama Sage"
```

Initialize and commit:

```powershell
git init
git add .
git commit -m "Initial Mama Sage video tool"
```

Create an empty GitHub repository, then connect it:

```powershell
git remote add origin https://github.com/YOUR_USER/YOUR_REPO.git
git branch -M main
git push -u origin main
```

## Install On The RTX 4060 Computer

Clone the repo:

```powershell
git clone https://github.com/YOUR_USER/YOUR_REPO.git
cd YOUR_REPO
```

Create `.env` from `.env.example` and paste your ElevenLabs API key:

```powershell
Copy-Item .env.example .env
notepad .env
```

Then install SadTalker for GPU:

```powershell
.\scripts\install-sadtalker-gpu.ps1
```

The installer uses:

- Python 3.10 embedded/portable.
- SadTalker from GitHub.
- PyTorch `2.0.1` + CUDA `11.8` wheels.
- `torchvision 0.15.2`, compatible with the older GFPGAN/SadTalker imports.
- The SadTalker and GFPGAN checkpoint files.

Verify that the output says:

```text
cuda_available True
```

## Generate First Video On RTX 4060

```powershell
npm run video -- ".\guiones\guion-01.txt"
```

Expected speed depends on video length and settings, but the RTX 4060 should be dramatically faster than CPU. Start with one short guion before launching a batch.

## Sources

PyTorch officially recommends using the CUDA build suited to the machine and provides CUDA 11.8 wheel commands for previous versions, including `torch==2.0.1`, `torchvision==0.15.2`, and `torchaudio==2.0.2`.

- https://docs.pytorch.org/get-started/locally/
- https://docs.pytorch.org/get-started/previous-versions/
