using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Threading;
using System.Windows.Forms;

class Launcher {
    const string Site = "http://127.0.0.1:8796";
    static Process host;
    static void Open() {
        string edge = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),
                                   @"Microsoft\Edge\Application\msedge.exe");
        if (File.Exists(edge)) Process.Start(edge, "--app=" + Site + "/welcome");
        else Process.Start(Site + "/welcome");
    }
    static bool Ready() {
        try {
            using (var client = new WebClient()) {
                client.Proxy = null;
                return client.DownloadString(Site + "/health").Contains("server_time_pkt")
                    && client.DownloadString(Site + "/welcome").Contains("id=\"root\"");
            }
        } catch (WebException) { return false; }
    }
    [STAThread]
    static int Main(string[] args) {
        bool check = Array.IndexOf(args, "--check") >= 0;
        bool first;
        using (var mutex = new Mutex(true, @"Local\PSXBriefingDesktop", out first)) {
            if (!first) { if (!check) Open(); return check ? 2 : 0; }
            try {
                var root = AppDomain.CurrentDomain.BaseDirectory;
                var python = Path.Combine(root, @".venv\Scripts\python.exe");
                var start = new ProcessStartInfo(File.Exists(python) ? python : "python.exe",
                    "server.py" + (check ? " --check" : ""));
                start.WorkingDirectory = root;
                start.CreateNoWindow = true;
                start.UseShellExecute = false;
                start.RedirectStandardInput = true;
                if (Ready()) throw new Exception("Port 8796 is already in use.");
                host = Process.Start(start);
                for (int n = 0; n < 120 && !host.HasExited && !Ready(); n++) Thread.Sleep(250);
                if (host.HasExited || !Ready()) throw new Exception("Cannot start the local service. Run Setup.cmd and check port 8796.");
                if (check) return 0;
                using (var tray = new NotifyIcon()) {
                    tray.Icon = SystemIcons.Application;
                    tray.Text = "PSX Briefing";
                    tray.ContextMenu = new ContextMenu();
                    tray.ContextMenu.MenuItems.Add("Open PSX Briefing", (s,e) => Open());
                    tray.ContextMenu.MenuItems.Add("Quit", (s,e) => Application.Exit());
                    tray.DoubleClick += (s,e) => Open();
                    tray.Visible = true;
                    Open();
                    Application.Run();
                    tray.Visible = false;
                }
                return 0;
            } catch (Exception ex) {
                if (!check) MessageBox.Show(ex.Message, "PSX Briefing");
                return 1;
            } finally {
                if (host != null && !host.HasExited) {
                    host.StandardInput.Close();
                    host.WaitForExit(10000);
                }
            }
        }
    }
}
