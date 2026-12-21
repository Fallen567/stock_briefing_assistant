# PSX Briefing for Windows

Extract the entire ZIP to a writable folder. Install Python 3.11 or later on PATH, then run Setup.cmd once with internet access. Open PSX Briefing.exe. Edge opens an app window, with the default browser as a fallback. Use the notification area icon to reopen the window or choose Quit to shut down the service. A local Python process stays active until Quit.

The app binds only to 127.0.0.1 on port 8796. It creates a separate local portfolio in %LOCALAPPDATA%/PSX Briefing/portfolio.db. It does not import or sync any existing portfolio. Avoid running a second copy of the development scheduler alongside the desktop app. No real portfolio or browser profile is packaged.

Developers can run python desktop/build.py from PowerShell after npm ci in frontend. The build uses the Windows .NET Framework compiler, creates a dated folder and ZIP under desktop/dist, and leaves the development frontend build unchanged. The launcher is unsigned. Run the executable with --check to probe the bundled server and Welcome page without opening a window, using a temporary database and no scheduler.
