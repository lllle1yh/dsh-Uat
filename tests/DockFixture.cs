using System;
using System.Windows.Forms;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;

class DockFixture : Form {
    [StructLayout(LayoutKind.Sequential)] struct WindowPos {
        public IntPtr Window, After;
        public int X, Y, Width, Height, Flags;
    }
    protected override void WndProc(ref Message message) {
        // Simulate an application that enforces a minimum client width.
        if (message.Msg == 0x46 && message.LParam != IntPtr.Zero) {
            var pos = (WindowPos)Marshal.PtrToStructure(message.LParam, typeof(WindowPos));
            if ((pos.Flags & 1) == 0 && pos.Width > 0 && pos.Width < 240) {
                pos.Width = 240;
                Marshal.StructureToPtr(pos, message.LParam, false);
            }
        }
        base.WndProc(ref message);
    }
    class TestInput : TextBox {
        public void TypeText(string text) {
            SelectAll();
            foreach (char c in text) {
                Message key = Message.Create(Handle, 0x102, (IntPtr)c, (IntPtr)1);
                WndProc(ref key);
            }
        }
    }
    [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr value);
    [DllImport("user32.dll")] static extern IntPtr GetParent(IntPtr hwnd);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out int pid);
    [DllImport("user32.dll", EntryPoint="GetWindowLongW")] static extern int Style(IntPtr hwnd, int index);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hwnd, out Rectangle rect);
    [DllImport("user32.dll")] static extern bool ScreenToClient(IntPtr hwnd, ref Point p);
    protected override bool ShowWithoutActivation { get { return true; } }
    static void Main() {
        SetThreadDpiAwarenessContext(new IntPtr(-4));
        if (Path.GetFileName(Application.ExecutablePath) == "HangarContent.exe") {
            RunContentWindows();
            return;
        }
        Application.Run(new DockFixture());
    }

    [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
    struct WindowClass {
        public uint Style;
        public IntPtr Proc;
        public int ClassExtra, WindowExtra;
        public IntPtr Instance, Icon, Cursor, Brush;
        public string Menu, Name;
    }
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern ushort RegisterClass(ref WindowClass cls);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode)] static extern IntPtr GetModuleHandle(string name);
    [DllImport("kernel32.dll", CharSet=CharSet.Ansi, ExactSpelling=true)] static extern IntPtr GetProcAddress(IntPtr module, string name);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)]
    static extern IntPtr CreateWindowEx(int ex, string cls, string title, int style, int x, int y, int w, int h,
        IntPtr parent, IntPtr menu, IntPtr instance, IntPtr data);
    [DllImport("user32.dll")] static extern bool SetLayeredWindowAttributes(IntPtr hwnd, uint color, byte alpha, uint flags);

    static IntPtr ContentWindow(string cls, IntPtr parent) {
        var type = new WindowClass { Instance=GetModuleHandle(null), Name=cls,
            Proc=GetProcAddress(GetModuleHandle("user32.dll"), "DefWindowProcW") };
        if (RegisterClass(ref type) == 0) throw new InvalidOperationException(cls);
        bool top = parent == IntPtr.Zero;
        var hwnd = CreateWindowEx(top ? 0x80000 : 0, cls, "", top ? 0x06CF0000 : 0x50000000,
            0,0,960,720,parent,IntPtr.Zero,type.Instance,IntPtr.Zero);
        if (hwnd == IntPtr.Zero) throw new InvalidOperationException(cls);
        if (top) SetLayeredWindowAttributes(hwnd, 0, 0, 2);
        return hwnd;
    }
    static void RunContentWindows() {
        string log = Application.ExecutablePath + ".state";
        var empty = ContentWindow("Chrome_WidgetWin_0", IntPtr.Zero);
        IntPtr main = IntPtr.Zero, renderer = IntPtr.Zero, surface = IntPtr.Zero;
        int lastWidth = 0;
        var elapsed = System.Diagnostics.Stopwatch.StartNew();
        var timer = new Timer { Interval = 30 };
        timer.Tick += delegate {
            if (GetParent(empty) != IntPtr.Zero || IsWindowVisible(empty)) {
                File.AppendAllText(log, "blank\n");
                Application.ExitThread();
                return;
            }
            if (elapsed.ElapsedMilliseconds > 450 && main == IntPtr.Zero)
                main = ContentWindow("Chrome_WidgetWin_1", IntPtr.Zero);
            if (elapsed.ElapsedMilliseconds > 750 && renderer == IntPtr.Zero) {
                surface = ContentWindow("Intermediate D3D Window", main);
                renderer = ContentWindow("Chrome_RenderWidgetHostHWND", main);
            }
            if (renderer != IntPtr.Zero && IsWindowVisible(renderer) && GetParent(main) != IntPtr.Zero) {
                int owner;
                GetWindowThreadProcessId(GetParent(GetParent(main)), out owner);
                Rectangle r;
                GetWindowRect(surface, out r);
                if (owner != 0 && lastWidth != r.Width-r.X) {
                    lastWidth = r.Width-r.X;
                    File.AppendAllText(log, "content " + owner + " " + lastWidth + "x" + (r.Height-r.Y) + "\n");
                }
            }
            if (elapsed.ElapsedMilliseconds > 9000 || File.Exists(log + ".stop")) Application.ExitThread();
        };
        timer.Start();
        Application.Run();
    }
    class Secondary : Form {
        protected override bool ShowWithoutActivation { get { return true; } }
    }
    DockFixture() {
        Form extra = null;
        string closeMode = "";
        FormClosing += delegate(object sender, FormClosingEventArgs e) {
            e.Cancel = closeMode != "";
            if (closeMode == "tray") Hide();
        };
        var input = new TestInput { Text = "initial" };
        var action = new Button { Top = 40 };
        int clicks = 0;
        action.Click += delegate { input.Text = "clicked-" + (++clicks); };
        Controls.Add(input);
        Controls.Add(action);
        StartPosition = FormStartPosition.Manual;
        Opacity = 0;
        FormBorderStyle = FormBorderStyle.None;
        Bounds = new Rectangle(15,15,1000,800);
        Shown += delegate {
            if (Path.GetFileName(Application.ExecutablePath) == "HangarCold.exe") {
                WatchColdStart();
                return;
            }
            Console.WriteLine("ready");
            var reader = new System.Threading.Thread(delegate() {
                string line;
                while ((line = Console.ReadLine()) != null && line != "stop") {
                    Invoke((Action)delegate {
                        if (line == "extra") {
                            extra = new Secondary { Text="Secondary", Size=new Size(530,410), Opacity=0,
                                FormBorderStyle=FormBorderStyle.None };
                            extra.Show();
                            Console.WriteLine("extra");
                            return;
                        }
                        if (line == "remove") {
                            extra.Close();
                            Console.WriteLine("removed");
                            return;
                        }
                        if (line == "refuse" || line == "tray") {
                            closeMode = line;
                            Console.WriteLine(closeMode);
                            return;
                        }
                        if (line == "control") {
                            action.PerformClick();
                            Console.WriteLine(action.CanSelect ? input.Text : "inactive:" + Visible + ":" + action.Visible + ":" + action.Enabled);
                            return;
                        }
                        if (line == "input") {
                            input.TypeText("test-123");
                            Console.WriteLine(input.CanSelect && input.Enabled ? input.Text : "inactive");
                            return;
                        }
                        if (line == "container") {
                            var container = GetParent(Handle);
                            var root = GetParent(container);
                            int owner, helper;
                            GetWindowThreadProcessId(root, out owner);
                            GetWindowThreadProcessId(container, out helper);
                            Rectangle area;
                            GetWindowRect(container, out area);
                            Point origin = area.Location;
                            ScreenToClient(root, ref origin);
                            Console.WriteLine("{0} {1} {2} {3} {4} {5} {6} {7}", owner, helper,
                                origin.X, origin.Y, area.Width-area.X, area.Height-area.Y,
                                (Style(container, -16) & 0x42000000) == 0x42000000,
                                (Style(Handle, -16) & 0x40000000) != 0);
                            return;
                        }
                        Rectangle r;
                        GetWindowRect(Handle, out r);
                        Point p = r.Location;
                        var parent = GetParent(Handle);
                        if (parent != IntPtr.Zero) ScreenToClient(parent, ref p);
                        Console.WriteLine("{0} {1} {2} {3} {4} {5}", parent != IntPtr.Zero ? 1 : 0,
                            IsWindowVisible(Handle) ? 1 : 0, p.X, p.Y, r.Width-r.X, r.Height-r.Y);
                    });
                }
                if (IsHandleCreated) BeginInvoke((Action)delegate { closeMode = ""; Close(); });
            });
            reader.IsBackground = true;
            reader.Start();
        };
    }

    // The helper starts this copy without stdio. Observe the actual parent chain
    // from inside the target, independent of any subsequent renderer request.
    void WatchColdStart() {
        var log = Application.ExecutablePath + ".state";
        var elapsed = System.Diagnostics.Stopwatch.StartNew();
        var timer = new Timer { Interval = 40 };
        string last = null;
        timer.Tick += delegate {
            var viewport = GetParent(Handle);
            int rootPid = 0;
            if (viewport != IntPtr.Zero) GetWindowThreadProcessId(GetParent(viewport), out rootPid);
            string state = rootPid + " " + IsWindowVisible(Handle) + " " + Width + " " + Height;
            if (state != last) File.AppendAllText(log, state + Environment.NewLine);
            last = state;
            if (elapsed.ElapsedMilliseconds > 12000 || File.Exists(log + ".stop")) {
                timer.Stop();
                Close();
            }
        };
        timer.Start();
    }
}
