using System;
using System.Diagnostics;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading.Tasks;

public sealed class DesktopDock : IDisposable {
    [StructLayout(LayoutKind.Sequential)] public struct Rect { public int X, Y, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)] struct Placement {
        public int Length, Flags, Show, MinX, MinY, MaxX, MaxY;
        public Rect Normal;
    }

    delegate bool Visitor(IntPtr hwnd, IntPtr data);
    [DllImport("user32.dll")] static extern bool EnumWindows(Visitor cb, IntPtr data);
    [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent, Visitor cb, IntPtr data);
    [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode)]
    static extern bool QueryFullProcessImageName(IntPtr process, uint flags, StringBuilder path, ref int length);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out int pid);
    [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr hwnd, uint relation);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool IsHungAppWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr hwnd, out Rect rect);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hwnd, out Rect rect);
    [DllImport("user32.dll")] static extern bool GetWindowPlacement(IntPtr hwnd, ref Placement placement);
    [DllImport("user32.dll")] static extern bool SetWindowPlacement(IntPtr hwnd, ref Placement placement);
    [DllImport("user32.dll", EntryPoint="GetWindowLongW")] static extern int Style(IntPtr hwnd, int index);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr hwnd, int command);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr hwnd, IntPtr after, int x, int y, int w, int h, uint flags);
    [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] static extern IntPtr GetWindowDpiAwarenessContext(IntPtr hwnd);
    [DllImport("user32.dll")] static extern int GetAwarenessFromDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr hwnd, StringBuilder text, int capacity);


    [StructLayout(LayoutKind.Sequential)] struct Point { public int X, Y; }
    [StructLayout(LayoutKind.Sequential)] struct Message {
        public IntPtr Window;
        public uint Id;
        public IntPtr WParam, LParam;
        public uint Time;
        public Point Pos;
        public uint Private;
    }
    [DllImport("user32.dll", EntryPoint="CreateWindowExW", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern IntPtr CreateWindowEx(int flags, string cls, string title, int style, int x, int y,
        int width, int height, IntPtr parent, IntPtr menu, IntPtr module, IntPtr param);
    [DllImport("user32.dll")] static extern bool DestroyWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern IntPtr GetParent(IntPtr hwnd);
    [DllImport("user32.dll")] static extern IntPtr SetParent(IntPtr hwnd, IntPtr parent);
    [DllImport("user32.dll", EntryPoint="SetWindowLongW")] static extern int SetStyle(IntPtr hwnd, int index, int style);
    [DllImport("user32.dll", EntryPoint="PeekMessageW")] static extern bool PeekMessage(out Message msg, IntPtr hwnd, uint min, uint max, uint remove);
    [DllImport("user32.dll")] static extern bool TranslateMessage(ref Message msg);
    [DllImport("user32.dll", EntryPoint="DispatchMessageW")] static extern IntPtr DispatchMessage(ref Message msg);
    [DllImport("user32.dll")] static extern bool ScreenToClient(IntPtr hwnd, ref Point point);
    [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr hwnd);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr hwnd, StringBuilder text, int size);
    [DllImport("user32.dll")] static extern bool PostMessage(IntPtr hwnd, uint message, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] static extern IntPtr GetFocus();
    [DllImport("user32.dll")] static extern IntPtr SetFocus(IntPtr hwnd);
    [DllImport("user32.dll")] static extern IntPtr GetActiveWindow();
    [DllImport("user32.dll")] static extern bool IsChild(IntPtr parent, IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr hwnd);
    delegate IntPtr ViewProc(IntPtr hwnd, uint message, IntPtr wp, IntPtr lp, IntPtr id, IntPtr data);
    [DllImport("comctl32.dll")] static extern bool SetWindowSubclass(IntPtr hwnd, ViewProc proc, IntPtr id, IntPtr data);
    [DllImport("comctl32.dll")] static extern IntPtr DefSubclassProc(IntPtr hwnd, uint message, IntPtr wp, IntPtr lp);
    const int Child = 0x40000000, Popup = unchecked((int)0x80000000), Visible = 0x10000000;
    const int ClipChildren = 0x02000000, ClipSiblings = 0x04000000;
    const int Frame = 0x00C00000 | 0x00040000 | 0x00080000 | 0x00030000;
    const int MinMax = 0x20000000 | 0x01000000;
    const int ExFrame = 0x40000 | 0x8 | 0x200 | 0x100 | 0x1;
    const int ExNoActivate = 0x08000000, ExNoParentNotify = 0x4;
    const uint FocusMessage = 0x0007, MouseActivate = 0x0021, ParentNotify = 0x0210;
    const int LeftDown = 0x0201, PointerDown = 0x0246;
    const uint NoActivate = 0x10, NoOwnerZOrder = 0x200, FrameChanged = 0x20;
    readonly IntPtr host, target;
    readonly int hostPid, targetPid, originalStyle, originalExStyle;
    IntPtr viewport;
    ViewProc viewportProc;
    IntPtr appFocus, hostFocus;
    bool focusRequested;
    Placement placement;
    bool suspended, attached, restored, shown, dismissed;
    int[] layout;

    // A parent/child HWND relationship connects UI queues across processes.
    // Pump the viewport thread while the stdin reader waits for the next layout.
    static void Pump() {
        Message message;
        for (int i=0; i<64 && PeekMessage(out message, IntPtr.Zero, 0, 0, 1); i++) {
            if (message.Id == 0x12) throw new InvalidOperationException("HOST_WINDOW");
            TranslateMessage(ref message);
            DispatchMessage(ref message);
        }
    }

    static int Pid(IntPtr hwnd) {
        int pid;
        return GetWindowThreadProcessId(hwnd, out pid) == 0 ? 0 : pid;
    }
    public static void UsePixels() { SetThreadDpiAwarenessContext(new IntPtr(-4)); }
    static void Reply(string value) { Console.WriteLine(value); Console.Out.Flush(); }

    // Tokens belong to this helper only. A UI selection can never specify a raw HWND.
    sealed class Choices {
        readonly Dictionary<int,Tuple<IntPtr,int>> options = new Dictionary<int,Tuple<IntPtr,int>>();
        int serial;
        public bool Active { get { return options.Count > 0; } }
        public IntPtr Resolve(int key, IntPtr[] current) {
            Tuple<IntPtr,int> row;
            if (!options.TryGetValue(key, out row) || Array.IndexOf(current, row.Item1) < 0 ||
                Pid(row.Item1) != row.Item2) return IntPtr.Zero;
            return row.Item1;
        }
        public void Offer(IntPtr[] current) {
            var previous = new Dictionary<int,Tuple<IntPtr,int>>(options);
            options.Clear();
            var rows = new List<string>();
            foreach (IntPtr hwnd in current) {
                Rect r;
                if (!GetWindowRect(hwnd, out r)) continue;
                int pid = Pid(hwnd), key = 0;
                foreach (var item in previous)
                    if (item.Value.Item1 == hwnd && item.Value.Item2 == pid) key = item.Key;
                if (key == 0) key = ++serial;
                options[key] = Tuple.Create(hwnd, pid);
                var label = new StringBuilder(81);
                GetWindowText(hwnd, label, label.Capacity);
                rows.Add(key + "," + (r.Right-r.X) + "," + (r.Bottom-r.Y) + "," +
                    Convert.ToBase64String(Encoding.UTF8.GetBytes(label.ToString())));
            }
            Reply("choices:" + String.Join(";", rows));
        }
    }

    [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
    struct Startup {
        public int Size;
        public string Reserved, Desktop, Title;
        public int X, Y, Width, Height, Columns, Rows, Fill, Flags;
        public short Show, ReservedSize;
        public IntPtr ReservedData, Input, Output, Error;
    }
    [StructLayout(LayoutKind.Sequential)] struct ProcessInfo {
        public IntPtr ProcessHandle, ThreadHandle;
        public int ProcessId, ThreadId;
    }
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern bool CreateProcess(string application, StringBuilder command, IntPtr processAttributes,
        IntPtr threadAttributes, bool inherit, uint flags, IntPtr env, string cwd, ref Startup start, out ProcessInfo info);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);

    static void StartApp(string exe) {
        string folder = Path.GetDirectoryName(exe);
        if (exe.IndexOf(@"\WindowsApps\", StringComparison.OrdinalIgnoreCase) >= 0) {
            using (Process.Start(new ProcessStartInfo(exe) {
                UseShellExecute = true, WorkingDirectory = folder, WindowStyle = ProcessWindowStyle.Hidden
            })) {}
            return;
        }
        // STARTF_USESHOWWINDOW + SW_HIDE; never pass the helper's protocol pipes to the app.
        var start = new Startup { Size = Marshal.SizeOf(typeof(Startup)), Flags = 1, Show = 0 };
        var command = new StringBuilder("\"" + exe + "\"");
        ProcessInfo info;
        if (!CreateProcess(exe, command, IntPtr.Zero, IntPtr.Zero, false, 0x08000000,
            IntPtr.Zero, folder, ref start, out info)) throw new InvalidOperationException("START_FAILED");
        CloseHandle(info.ThreadHandle);
        CloseHandle(info.ProcessHandle);
    }

    // The initial lookup is read-only. Only the very same window can be accepted later.
    public static int Main(string[] args) {
        DesktopDock window = null;
        try {
            UsePixels();
            int pid = Int32.Parse(args[0]);
            Stopwatch launch = null;
            int[] pending = null;
            bool concealed = false;
            IntPtr offered = IntPtr.Zero;
            int offeredPid = 0;
            var choices = new Choices();
            bool selecting = false;
            Reply("ready");
            using (var input = new StreamReader(Console.OpenStandardInput(), Encoding.UTF8)) {
                // A prewarmed helper waits here, without looking up or moving a window.
                string init = input.ReadLine();
                if (init == null || init == "release") return 0;
                string[] paths = Encoding.UTF8.GetString(Convert.FromBase64String(init)).Split('\n');
                string exe = paths[0];
                string gui = paths.Length == 2 ? paths[1] : null;
                IntPtr parent = Host(pid, args[1]);
                while (true) {
                    var next = Task.Run(() => input.ReadLine());
                    var idle = Stopwatch.StartNew();
                    long checkedAt = 0;
                    while (!next.Wait(window != null ? 10 : launch == null ? 150 : 25)) {
                        if (Pid(parent) != pid || idle.Elapsed.TotalSeconds > 35) return 0;
                        // Don't wait for another renderer heartbeat to attach a new native window.
                        if (window == null && launch != null && pending != null && !selecting) {
                            var ready = Candidates(exe, 0, true, gui);
                            if (ready.Length > 1) selecting = true;
                            else if (ready.Length == 1) {
                                window = new DesktopDock(parent, ready[0]);
                                window.Place(pending, concealed);
                            } else if (launch.Elapsed.TotalSeconds > 25) throw new InvalidOperationException("START_TIMEOUT");
                        }
                        if (window != null) {
                            Pump();
                            window.ApplyFocus();
                            if (idle.ElapsedMilliseconds - checkedAt >= 100) {
                                window.Follow();
                                checkedAt = idle.ElapsedMilliseconds;
                            }
                        }
                    }
                    Pump();
                    string line = next.Result;
                    if (line == null || line == "release") break;
                    if (line == "close") {
                        if (window == null && launch != null && !selecting) {
                            // A click immediately after launching can precede the first HWND.
                            var closing = Stopwatch.StartNew();
                            while (closing.ElapsedMilliseconds < 3000) {
                                var candidates = Candidates(exe, 0, true, gui);
                                if (candidates.Length > 1) break;
                                if (candidates.Length == 1) {
                                    window = new DesktopDock(parent, candidates[0]);
                                    window.Place(pending, true);
                                    break;
                                }
                                System.Threading.Thread.Sleep(30);
                            }
                            if (window == null) { Reply("retained"); continue; }
                        }
                        // An offer or picker has not transferred ownership of an existing window.
                        if (window != null && !window.CloseWindow()) { Reply("retained"); continue; }
                        Reply("closed");
                        break;
                    }
                    if (window != null && window.Dismissed()) {
                        Reply("closed");
                        break;
                    }
                    if (line == "hide") {
                        concealed = true;
                        if (window != null) window.Hide();
                        Reply("hidden");
                        continue;
                    }
                    bool accept = line.StartsWith("move ");
                    int pick = 0;
                    if (line.StartsWith("pick ")) {
                        int end = line.IndexOf(' ', 5);
                        pick = Int32.Parse(line.Substring(5, end-5));
                        line = line.Substring(end+1);
                    }
                    string[] parts = (accept ? line.Substring(5) : line).Split(' ');
                    if (parts.Length != 6) throw new InvalidOperationException("BOUNDS");
                    int[] r = Array.ConvertAll(parts, Int32.Parse);
                    pending = r;
                    concealed = false;
                    if (Pid(parent) != pid) throw new InvalidOperationException("HOST_WINDOW");
                    if (window == null) {
                        var found = Candidates(exe, 0, true, gui);
                        if (found.Length > 1 || choices.Active || pick != 0 || selecting) {
                            if (found.Length == 0) throw new InvalidOperationException("WINDOW_CHANGED");
                            IntPtr selected = choices.Resolve(pick, found);
                            if (selected == IntPtr.Zero) {
                                selecting = true;
                                choices.Offer(found);
                                continue;
                            }
                            found = new IntPtr[] { selected };
                        }
                        if (found.Length == 0) {
                            if (offered != IntPtr.Zero) throw new InvalidOperationException("WINDOW_CHANGED");
                            if (launch == null) {
                                launch = Stopwatch.StartNew();
                                StartApp(exe);
                            }
                            if (launch.Elapsed.TotalSeconds > 25) throw new InvalidOperationException("START_TIMEOUT");
                            Reply("starting");
                            continue;
                        }
                        if (pick == 0 && launch == null && (!accept || offered != found[0] || offeredPid != Pid(found[0]))) {
                            offered = found[0]; offeredPid = Pid(offered);
                            Reply("existing");
                            continue;
                        }
                        window = new DesktopDock(parent, found[0]);
                    }
                    window.Place(r);
                    Reply(window.IsAttached() ? "attached" : "starting");
                }
            }
            return 0;
        } catch (Exception e) {
            Reply("error:" + (e is InvalidOperationException && System.Text.RegularExpressions.Regex.IsMatch(e.Message, "^[A-Z_]+$") ? e.Message : "UNAVAILABLE"));
            return 1;
        } finally {
            if (window != null) {
                try { window.Dispose(); }
                catch { Reply("error:RESTORE_FAILED"); }
            }
        }
    }

    static string ClassName(IntPtr hwnd) {
        var name = new StringBuilder(128);
        GetClassName(hwnd, name, name.Capacity);
        return name.ToString();
    }

    // Chromium may create a full-sized, captionless background HWND first.
    // An actual content window owns a renderer child, even when SW_HIDE was honored.
    static bool HasContent(IntPtr hwnd, string name) {
        if (!name.StartsWith("Chrome_WidgetWin_", StringComparison.Ordinal)) return true;
        bool content = false;
        EnumChildWindows(hwnd, delegate(IntPtr child, IntPtr data) {
            content = ClassName(child) == "Chrome_RenderWidgetHostHWND";
            return !content;
        }, IntPtr.Zero);
        return content;
    }

    static bool IsTarget(int pid, string exe, string gui) {
        IntPtr process = OpenProcess(0x1000, false, pid);
        if (process == IntPtr.Zero) return false;
        try {
            var path = new StringBuilder(1024);
            int length = path.Capacity;
            if (!QueryFullProcessImageName(process, 0, path, ref length)) return false;
            string image = path.ToString();
            return String.Equals(image, exe, StringComparison.OrdinalIgnoreCase) ||
                String.Equals(image, gui, StringComparison.OrdinalIgnoreCase);
        } finally { CloseHandle(process); }
    }

    public static IntPtr[] Candidates(string exe, int onlyPid, bool allowHidden, string gui = null) {
        var matches = new Dictionary<int,bool>();
        var windows = new List<IntPtr>();
        var hidden = new List<IntPtr>();
        bool weixin = String.Equals(Path.GetFileName(exe), "Weixin.exe", StringComparison.OrdinalIgnoreCase);
        EnumWindows(delegate(IntPtr hwnd, IntPtr data) {
            int pid = Pid(hwnd);
            if ((onlyPid != 0 && pid != onlyPid) || GetWindow(hwnd, 4) != IntPtr.Zero) return true;
            if ((Style(hwnd, -16) & Child) != 0 || (Style(hwnd, -20) & 0x80) != 0) return true;
            Rect bounds;
            if (!GetWindowRect(hwnd, out bounds)) return true;
            if (!IsIconic(hwnd) && (bounds.Right - bounds.X < 240 || bounds.Bottom - bounds.Y < 160)) return true;
            bool match;
            if (!matches.TryGetValue(pid, out match)) matches[pid] = match = IsTarget(pid, exe, gui);
            if (!match) return true;
            string name = ClassName(hwnd);
            if (name == "#32770" || name == "ConsoleWindowClass" || !HasContent(hwnd, name)) return true;
            if (name.IndexOf("TrayIconMessageWindow", StringComparison.OrdinalIgnoreCase) >= 0) return true;
            if (weixin && name.StartsWith("Qt") && !IsWindowVisible(hwnd) &&
                !IsIconic(hwnd) && bounds.Right-bounds.X < 320 && bounds.Bottom-bounds.Y < 320) return true;
            if (IsWindowVisible(hwnd)) windows.Add(hwnd);
            else if (allowHidden) hidden.Add(hwnd);
            return true;
        }, IntPtr.Zero);
        return (windows.Count == 0 ? hidden : windows).ToArray();
    }

    public static IntPtr Host(int pid, string exe) {
        var frames = Candidates(exe, pid, false);
        if (frames.Length != 1) throw new InvalidOperationException("HOST_WINDOW");
        return frames[0];
    }

    public static bool Compatible(IntPtr a, IntPtr b) {
        return GetAwarenessFromDpiAwarenessContext(GetWindowDpiAwarenessContext(a)) ==
               GetAwarenessFromDpiAwarenessContext(GetWindowDpiAwarenessContext(b));
    }

    public DesktopDock(IntPtr parent, IntPtr app) {
        host = parent; target = app;
        hostPid = Pid(host); targetPid = Pid(target);
        if (hostPid == 0 || targetPid == 0 || host == target || GetParent(target) != IntPtr.Zero)
            throw new InvalidOperationException("WINDOW_CHANGED");
        if (!Compatible(host, target)) throw new InvalidOperationException("DPI_MISMATCH");
        if (IsHungAppWindow(target)) throw new InvalidOperationException("NOT_RESPONDING");
        placement.Length = Marshal.SizeOf(typeof(Placement));
        if (!GetWindowPlacement(target, ref placement)) throw new InvalidOperationException("NO_PLACEMENT");
        if (!IsWindowVisible(target) || IsIconic(target)) placement.Show = 4;
        originalStyle = Style(target, -16);
        originalExStyle = Style(target, -20);
        if ((originalStyle & Child) != 0) throw new InvalidOperationException("WINDOW_CHANGED");
    }

    bool Alive() { return Pid(target) == targetPid; }

    bool InApp(IntPtr hwnd) {
        return hwnd != IntPtr.Zero && (hwnd == target || IsChild(target, hwnd));
    }

    // Subclass only the helper's own viewport. Let a clicked native control
    // take focus first, then handle applications with a custom-drawn editor.
    IntPtr ViewMessage(IntPtr hwnd, uint message, IntPtr wp, IntPtr lp, IntPtr id, IntPtr data) {
        int action = (int)(wp.ToInt64() & 0xffff);
        if (message == FocusMessage || message == MouseActivate ||
            (message == ParentNotify && (action == LeftDown || action == PointerDown)))
            focusRequested = true;
        return DefSubclassProc(hwnd, message, wp, lp);
    }

    void ApplyFocus() {
        if (!focusRequested) return;
        focusRequested = false;
        if (suspended || restored || dismissed || GetActiveWindow() != host ||
            !IsAttached() || !IsWindowEnabled(target)) return;
        IntPtr current = GetFocus();
        if (InApp(current)) return;
        if (current != IntPtr.Zero && current != viewport && current != host &&
            (!IsChild(host, current) || Pid(current) != hostPid)) return;
        if (current != viewport) hostFocus = current;
        IntPtr next = InApp(appFocus) && IsWindowVisible(appFocus) && IsWindowEnabled(appFocus)
            ? appFocus : target;
        SetFocus(next);
    }

    void ReturnFocus() {
        focusRequested = false;
        IntPtr current = GetFocus();
        if (!InApp(current)) return;
        appFocus = current;
        if (GetActiveWindow() != host || Pid(host) != hostPid) return;
        SetFocus(IsChild(host, hostFocus) && Pid(hostFocus) == hostPid &&
            IsWindowVisible(hostFocus) && IsWindowEnabled(hostFocus) ? hostFocus : host);
    }

    void Attach(int x, int y, int w, int h) {
        // Do not use a popup or a second top-level window. The host owns a clipped,
        // non-focusable viewport and only the application owns its controls.
        viewport = CreateWindowEx(0, "STATIC", "", Child | ClipChildren | ClipSiblings,
            x, y, w, h, host, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero);
        if (viewport == IntPtr.Zero || GetParent(viewport) != host)
            throw new InvalidOperationException("VIEWPORT_FAILED");
        viewportProc = ViewMessage;
        if (!SetWindowSubclass(viewport, viewportProc, (IntPtr)1, IntPtr.Zero))
            throw new InvalidOperationException("VIEWPORT_FAILED");
        if (!Alive() || GetParent(target) != IntPtr.Zero) throw new InvalidOperationException("WINDOW_CHANGED");
        attached = true;
        ShowWindow(target, 0);
        SetStyle(target, -16, (originalStyle & ~(Popup | Frame | MinMax | Visible)) | Child | ClipSiblings);
        SetStyle(target, -20, originalExStyle & ~(ExFrame | ExNoActivate | ExNoParentNotify));
        if ((Style(target, -16) & (Child | Popup)) != Child)
            throw new InvalidOperationException("STYLE_DENIED");
        SetParent(target, viewport);
        VerifyHierarchy();
        if (!SetWindowPos(target, IntPtr.Zero, 0, 0, w, h, NoActivate | NoOwnerZOrder | FrameChanged))
            throw new InvalidOperationException("RESIZE_FAILED");
        // ShowWindow synchronizes framework visibility; SWP_SHOWWINDOW alone can leave
        // controls logically hidden. Subsequent hides only affect our own viewport.
        ShowWindow(target, 4);
    }

    void VerifyHierarchy() {
        if (!Alive()) throw new InvalidOperationException("WINDOW_CHANGED");
        if (GetParent(viewport) != host || GetParent(target) != viewport ||
            (Style(target, -16) & (Child | Popup)) != Child)
            throw new InvalidOperationException("PARENT_DENIED");
    }

    static bool Matches(IntPtr window, IntPtr parent, int x, int y, int w, int h) {
        Rect actual;
        if (!GetWindowRect(window, out actual)) return false;
        Point pos = new Point { X = actual.X, Y = actual.Y };
        return ScreenToClient(parent, ref pos) && pos.X == x && pos.Y == y &&
            actual.Right-actual.X == w && actual.Bottom-actual.Y == h;
    }

    public void Hide() {
        suspended = true;
        ReturnFocus();
        if (viewport != IntPtr.Zero) ShowWindow(viewport, 0);
    }

    // SW_HIDE on the viewport is not a tray close. Check the target's own style.
    bool Dismissed() {
        if (shown && (!Alive() || (Style(target, -16) & Visible) == 0)) dismissed = true;
        return dismissed;
    }

    bool CloseWindow() {
        if (Dismissed()) return true;
        VerifyHierarchy();
        if (!PostMessage(target, 0x0010, IntPtr.Zero, IntPtr.Zero)) return false;
        var wait = Stopwatch.StartNew();
        while (wait.ElapsedMilliseconds < 1500) {
            Pump();
            if (Dismissed()) return true;
            System.Threading.Thread.Sleep(15);
        }
        return false;
    }

    // Only resize full-client compositor surfaces, never individual renderer panes.
    void FitSurface() {
        Rect client;
        if (!GetClientRect(target, out client) || client.Right <= 0 || client.Bottom <= 0) return;
        EnumChildWindows(target, delegate(IntPtr child, IntPtr data) {
            if (GetParent(child) != target) return true;
            string name = ClassName(child);
            if (name != "Intermediate D3D Window" && name != "MMUIRenderSubWindowHW") return true;
            if (!Matches(child, target, 0, 0, client.Right, client.Bottom))
                SetWindowPos(child, IntPtr.Zero, 0, 0, client.Right, client.Bottom, NoActivate | NoOwnerZOrder | 0x4);
            return true;
        }, IntPtr.Zero);
    }

    public bool IsAttached() {
        return attached && Alive() && GetParent(target) == viewport && GetParent(viewport) == host &&
            IsWindowVisible(viewport) && IsWindowVisible(target) && HasContent(target, ClassName(target));
    }

    public void Place(int[] r, bool hidden = false) {
        layout = r;
        suspended = hidden;
        Follow();
    }

    public void Follow() {
        if (Dismissed()) return;
        if (!Alive()) throw new InvalidOperationException("WINDOW_CHANGED");
        if (Pid(host) != hostPid) throw new InvalidOperationException("HOST_WINDOW");
        if (attached) VerifyHierarchy();
        if (layout == null || (suspended && attached)) return;
        if (attached && (IsIconic(host) || !IsWindowVisible(host))) return;
        Rect box;
        if (!GetClientRect(host, out box) || box.Right <= 0 || box.Bottom <= 0)
            throw new InvalidOperationException("HOST_WINDOW");
        double sx = (double)box.Right / layout[4], sy = (double)box.Bottom / layout[5];
        int x = (int)Math.Round(layout[0] * sx), y = (int)Math.Round(layout[1] * sy);
        int w = Math.Min(box.Right - x, (int)Math.Round(layout[2] * sx));
        int h = Math.Min(box.Bottom - y, (int)Math.Round(layout[3] * sy));
        if (x < 0 || y < 0 || w < 1 || h < 1) throw new InvalidOperationException("BOUNDS");
        if (!attached) Attach(x, y, w, h);
        shown = (Style(target, -16) & Visible) != 0;
        if (suspended || IsIconic(host) || !IsWindowVisible(host)) return;
        if (IsHungAppWindow(target)) throw new InvalidOperationException("NOT_RESPONDING");
        if (!Matches(viewport, host, x, y, w, h) || !IsWindowVisible(viewport)) {
            if (!SetWindowPos(viewport, IntPtr.Zero, x, y, w, h, NoActivate | NoOwnerZOrder))
                throw new InvalidOperationException("RESIZE_FAILED");
        }
        if (!Matches(target, viewport, 0, 0, w, h)) {
            if (!SetWindowPos(target, IntPtr.Zero, 0, 0, w, h, NoActivate | NoOwnerZOrder))
                throw new InvalidOperationException("RESIZE_FAILED");
            if (!Matches(target, viewport, 0, 0, w, h))
                throw new InvalidOperationException("TOO_SMALL");
        }
        if (!IsWindowVisible(viewport)) {
            ShowWindow(viewport, 4);
            focusRequested = true;
        }
        FitSurface();
        VerifyHierarchy();
        if (IsIconic(target) || IsZoomed(target) || !IsWindowVisible(target) || !Matches(viewport, host, x, y, w, h))
            throw new InvalidOperationException("SHOW_FAILED");
        ApplyFocus();
    }

    public void Dispose() {
        if (restored) return;
        restored = true;
        // WM_CLOSE can hide the HWND just before destroying it. Only detach a
        // surviving tray window; keep pumping while the app finishes closing.
        if (dismissed && Alive()) {
            var settling = Stopwatch.StartNew();
            while (Alive() && settling.ElapsedMilliseconds < 150) {
                Pump();
                System.Threading.Thread.Sleep(5);
            }
        }
        if (attached && Alive()) {
            ReturnFocus();
            if (GetParent(target) == viewport) SetParent(target, IntPtr.Zero);
            SetStyle(target, -16, originalStyle & ~Visible);
            SetStyle(target, -20, originalExStyle);
            if (GetParent(target) == viewport) SetParent(target, IntPtr.Zero);
            if (GetParent(target) == viewport) throw new InvalidOperationException("RESTORE_FAILED");
            SetWindowPos(target, IntPtr.Zero, 0, 0, 0, 0, 0x7 | FrameChanged | NoActivate | NoOwnerZOrder);
            if (dismissed) placement.Show = 0;
            else if (placement.Show == 1) placement.Show = 4;
            if (!SetWindowPlacement(target, ref placement) && Alive())
                throw new InvalidOperationException("RESTORE_FAILED");
        }
        if (viewport != IntPtr.Zero) DestroyWindow(viewport);
        GC.KeepAlive(viewportProc);
    }
}
