using System;
using System.Drawing;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

// All three processes run on a separate, never-activated desktop. No system input
// is injected. The test sends key messages only to the focused test window.
class FocusProbe : Form {
    [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
    struct Startup {
        public int cb; public string reserved, desktop, title;
        public int x,y,width,height,cols,rows,style,flags;
        public short show,zero;
        public IntPtr padding,input,output,error;
    }
    [StructLayout(LayoutKind.Sequential)] struct Info { public IntPtr process,thread; public int pid,tid; }
    [DllImport("user32", CharSet=CharSet.Unicode)] static extern IntPtr CreateDesktop(string name, string dev, IntPtr mode, int flags, int access, IntPtr sa);
    [DllImport("user32")] static extern bool CloseDesktop(IntPtr desk);
    [DllImport("kernel32", CharSet=CharSet.Unicode)] static extern bool CreateProcess(string app, StringBuilder cmd, IntPtr p, IntPtr t, bool inherit, uint flags, IntPtr env, string cwd, ref Startup start, out Info info);
    [DllImport("kernel32")] static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32")] static extern uint WaitForSingleObject(IntPtr h, uint ms);
    [DllImport("user32")] static extern IntPtr GetFocus();
    [DllImport("user32")] static extern IntPtr GetActiveWindow();
    [DllImport("user32")] static extern IntPtr SetActiveWindow(IntPtr h);
    [DllImport("user32")] static extern IntPtr GetParent(IntPtr h);
    [DllImport("user32")] static extern bool IsChild(IntPtr h, IntPtr c);
    [DllImport("user32")] static extern bool PostMessage(IntPtr h, int msg, IntPtr wp, IntPtr lp);
    [DllImport("user32", SetLastError=true)] static extern IntPtr SendMessageTimeout(IntPtr h, int msg, IntPtr wp, IntPtr lp, uint flags, uint timeout, out IntPtr result);
    [DllImport("user32")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr value);
    static string dir = AppDomain.CurrentDomain.BaseDirectory;
    static string log = Path.Combine(dir, "focus.log");
    static void Log(string msg) { File.AppendAllText(log,msg + Environment.NewLine); }
    static int Main(string[] args) {
        if (args.Length == 0) {
            string name = "HangarFocus" + Guid.NewGuid().ToString("N");
            IntPtr desktop = CreateDesktop(name,null,IntPtr.Zero,0,0x1ff,IntPtr.Zero);
            if (desktop == IntPtr.Zero) return 2;
            try {
                var init = new Startup { cb=Marshal.SizeOf(typeof(Startup)), desktop=name };
                Info info;
                string exe = Application.ExecutablePath;
                if (!CreateProcess(exe,new StringBuilder("\""+exe+"\" host"),IntPtr.Zero,IntPtr.Zero,false,0,IntPtr.Zero,dir,ref init,out info)) return 3;
                CloseHandle(info.thread);
                try { return WaitForSingleObject(info.process,18000)==0 ? 0 : 4; }
                finally { CloseHandle(info.process); }
            } finally { CloseDesktop(desktop); }
        }
        SetThreadDpiAwarenessContext((IntPtr)(-4));
        Application.Run(new FocusProbe(args[0]=="host"));
        return 0;
    }
    readonly TextBox editor = new TextBox { Width=260 };
    FocusProbe(bool host) {
        ClientSize=new Size(1000,800);
        FormBorderStyle=FormBorderStyle.None;
        Controls.Add(editor);
        if (host) Shown += delegate { BeginInvoke((Action)Run); };
        else {
            editor.TextChanged += delegate { File.WriteAllText(Path.Combine(dir,"value"),editor.Text); };
            Shown += delegate {
                File.WriteAllText(Path.Combine(dir,"hwnd"),Handle.ToInt64().ToString());
                var timer = new System.Windows.Forms.Timer { Interval=14000 };
                timer.Tick += delegate { Close(); };
                timer.Start();
            };
        }
    }
    void Wait(int ms) {
        var watch=Stopwatch.StartNew();
        do { Application.DoEvents(); Thread.Sleep(5); } while(watch.ElapsedMilliseconds<ms);
    }
    string Reply(Process helper,string line) {
        if(line!=null)helper.StandardInput.WriteLine(line);
        var reply=helper.StandardOutput.ReadLineAsync();
        for(int i=0;!reply.IsCompleted && i<250;i++) Wait(10);
        if(!reply.IsCompleted)throw new Exception("timeout");
        return reply.Result;
    }
    void Run() {
        Process child=null, helper=null;
        try {
            string app=Path.Combine(dir,"Guest.exe");
            child=Process.Start(new ProcessStartInfo(app,"guest"){UseShellExecute=false});
            string file=Path.Combine(dir,"hwnd");
            for(int i=0;!File.Exists(file)&&i<300;i++)Wait(10);
            Wait(50);
            IntPtr guest=new IntPtr(Int64.Parse(File.ReadAllText(file)));
            helper=Process.Start(new ProcessStartInfo(Path.Combine(dir,"DesktopDock.exe"),
                Process.GetCurrentProcess().Id+" \""+Application.ExecutablePath+"\""){
                UseShellExecute=false,CreateNoWindow=true,RedirectStandardInput=true,RedirectStandardOutput=true
            });
            if(Reply(helper,null)!="ready")throw new Exception("not ready");
            helper.StandardInput.WriteLine(Convert.ToBase64String(Encoding.UTF8.GetBytes(app)));
            const string rect="150 100 780 650 1000 800";
            if(Reply(helper,rect)!="existing" || Reply(helper,"move "+rect)!="attached")throw new Exception("attach failed");
            IntPtr viewport=GetParent(guest);
            if(GetParent(viewport)!=Handle)throw new Exception("invalid host");
            for(int i=0;i<2;i++){
                SetActiveWindow(Handle);
                editor.Focus();
                if(i==1)Reply(helper,rect);
                Wait(100);
                Log("active="+(GetActiveWindow()==Handle)+" initialHostFocus="+editor.Focused);
                // Simulate the parent notification Windows gives the viewport when
                // an app draws its own edit region instead of using a native EDIT.
                IntPtr result;
                if (SendMessageTimeout(viewport,0x210,(IntPtr)0x201,(IntPtr)0x000a000a,2,600,out result)==IntPtr.Zero)
                    throw new Exception("no click notification "+Marshal.GetLastWin32Error());
                Wait(160);
                IntPtr focus=GetFocus();
                if(focus==IntPtr.Zero || !IsChild(Handle,focus))throw new Exception("no local focus");
                Log("guestFocus="+(focus==guest||IsChild(guest,focus)));
                int keyData = ((2+i)<<16) | 1;
                PostMessage(focus,0x100,(IntPtr)(0x31+i),(IntPtr)keyData);
                PostMessage(focus,0x101,(IntPtr)(0x31+i),(IntPtr)(keyData | unchecked((int)0xc0000000)));
                Wait(160);
                string value=Path.Combine(dir,"value");
                Log("guest="+(File.Exists(value)?File.ReadAllText(value):"")+" host="+editor.Text);
                Reply(helper,"hide");
                Wait(80);
                Log("leftGuest="+(GetFocus()!=guest && !IsChild(guest,GetFocus())));
            }
        } catch(Exception e) { Log("ERROR "+e.Message); }
        finally {
            if(helper!=null&&!helper.HasExited){
                helper.StandardInput.WriteLine("release");
                for(int i=0;!helper.HasExited&&i<200;i++)Wait(10);
            }
            if(child!=null&&!child.HasExited)child.CloseMainWindow();
            if(child!=null && !child.WaitForExit(1500))child.Kill();
            Close();
        }
    }
}
