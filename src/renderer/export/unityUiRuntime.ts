import { UNITY_FX_RUNTIME } from './unityUiFx';

/** Components that the uGUI prefabs carry. One file each: Unity finds a component by its file name. */

const HEAD = '// Made by PredatorPaint. Every exported screen brings the same file: keep all screens of a game in one export folder.\n';

const BUTTON = `${HEAD}using System;
using TMPro;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.UI;

/// A normal Button (onClick, interactable, navigation) that shows the designed looks: hover, pressed, focused, disabled.
[AddComponentMenu("UI/PredatorPaint Button")]
public class PredatorButton : Button
{
    [Serializable] public class Look
    {
        [Tooltip("hover, pressed, focused or disabled")] public string state;
        [Tooltip("Empty = the normal picture")] public Sprite picture;
        public float scale = 1, opacity = 1;
        public Vector2 move;
        public bool recolorText;
        public Color textColor = Color.white;
    }

    [Tooltip("Picture without any look; empty = the one shown at the start")] public Sprite rest;
    [Tooltip("Empty = the usual color tint of Unity")] public Look[] looks = new Look[0];
    public Image art;
    public CanvasGroup group;
    public float seconds = 0.15f;
    public string easing = "ease-out";

    Sprite restPicture;
    Vector3 restScale;
    float restOpacity = 1;
    TMP_Text[] texts;
    Color[] restColors, fromColors;
    Image ghost;
    Look now;
    bool ready, inside;
    Vector2 moved, fromMove;
    float time = 1, scale = 1, opacity = 1, fromScale, fromOpacity;

    // Not in Awake: that one is not called when play mode starts without loading the scene again.
    void Prepare()
    {
        restScale = transform.localScale;
        if (art != null) restPicture = rest != null ? rest : art.sprite;
        if (group != null) restOpacity = group.alpha;
        texts = GetComponentsInChildren<TMP_Text>(true);
        restColors = Array.ConvertAll(texts, t => t.color);
        fromColors = (Color[])restColors.Clone();
        ready = true;
    }

    public override void OnPointerEnter(PointerEventData e) { inside = true; base.OnPointerEnter(e); }
    public override void OnPointerExit(PointerEventData e) { inside = false; base.OnPointerExit(e); }
    protected override void OnDisable()
    {
        inside = false;
        base.OnDisable();
        if (ready) Show(null, true); // a menu that opens again starts fresh
        ready = false;
    }

    /// A look that stays, whatever the mouse does: a toggle that is on.
    protected virtual string Steady { get { return null; } }
    public void Refresh(bool instant) { DoStateTransition(currentSelectionState, instant); }

    Look Find(string state) { return Array.Find(looks, l => l.state == state); }

    protected override void DoStateTransition(SelectionState state, bool instant)
    {
        if (looks.Length == 0) { base.DoStateTransition(state, instant); return; }
        if (!Application.isPlaying) return;
        if (!ready) Prepare();
        Look next = null;
        if (state == SelectionState.Disabled) next = Find("disabled");
        else if (state == SelectionState.Pressed) next = Find("pressed") ?? Find("hover");
        else if (state == SelectionState.Highlighted) next = Find("hover");
        else if (state == SelectionState.Selected)
        {
            // After a click Unity keeps a button selected. Without a look for it, only a gamepad or the keyboard shows it.
            next = Find("focused");
            if (inside) next = Find("hover") ?? next;
            else if (next == null && !clicked) next = Find("hover");
        }
        if (Steady != null && state != SelectionState.Disabled) next = Find(Steady) ?? next;
        Show(next, instant);
    }

    // Selected without the mouse on it and without a click before: moved here by keys or a gamepad.
    bool clicked;
    public override void OnSelect(BaseEventData e) { clicked = e is PointerEventData; base.OnSelect(e); }

    void Show(Look next, bool instant)
    {
        if (next == now && !instant) return;
        now = next;
        fromScale = scale; fromOpacity = opacity; fromMove = moved;
        for (int i = 0; i < texts.Length; i++) if (texts[i] != null) fromColors[i] = texts[i].color;
        if (art != null)
        {
            var picture = next != null && next.picture != null ? next.picture : restPicture;
            if (picture != art.sprite)
            {
                if (!instant && seconds > 0) Fade(art.sprite);
                art.sprite = picture;
            }
        }
        time = instant || seconds <= 0 ? 1 : 0;
        Apply();
    }

    /// The picture before stays on top and fades away.
    void Fade(Sprite before)
    {
        if (ghost == null)
        {
            var go = new GameObject("Fade", typeof(RectTransform));
            var rt = (RectTransform)go.transform;
            rt.SetParent(art.transform, false);
            rt.SetAsFirstSibling();
            rt.anchorMin = Vector2.zero; rt.anchorMax = Vector2.one;
            rt.offsetMin = rt.offsetMax = Vector2.zero;
            ghost = go.AddComponent<Image>();
            ghost.raycastTarget = false;
        }
        ghost.type = art.type;
        ghost.sprite = before;
        ghost.enabled = true;
    }

    void Update()
    {
        if (!ready || time >= 1) return;
        time = Mathf.Min(1, time + Time.unscaledDeltaTime / seconds); // also while the game is paused
        Apply();
    }

    void Apply()
    {
        float k = Ease(time);
        scale = Mathf.LerpUnclamped(fromScale, now != null ? now.scale : 1, k);
        opacity = Mathf.Lerp(fromOpacity, now != null ? now.opacity : 1, k);
        var move = Vector2.LerpUnclamped(fromMove, now != null ? now.move : Vector2.zero, k);
        transform.localScale = new Vector3(restScale.x * scale, restScale.y * scale, restScale.z);
        ((RectTransform)transform).anchoredPosition += move - moved;
        moved = move;
        if (group != null) group.alpha = restOpacity * opacity;
        for (int i = 0; i < texts.Length; i++)
            if (texts[i] != null) texts[i].color = Color.Lerp(fromColors[i], now != null && now.recolorText ? now.textColor : restColors[i], k);
        if (ghost == null) return;
        ghost.color = new Color(art.color.r, art.color.g, art.color.b, art.color.a * (1 - Mathf.Clamp01(k)));
        if (time >= 1) ghost.enabled = false;
    }

    float Ease(float t)
    {
        if (t >= 1) return 1;
        if (easing == "linear") return t;
        if (easing == "ease-in-out") return t * t * (3 - 2 * t);
        float u = t - 1;
        if (easing == "spring") return 1 + 2.56f * u * u * u + 1.56f * u * u;
        return 1 + u * u * u;
    }
}
`;

const BAR = `${HEAD}using System.Globalization;
using TMPro;
using UnityEngine;
using UnityEngine.UI;

/// Health, mana, loading: bar.Set(35, 100) or bar.Value = 0.35f.
[AddComponentMenu("UI/PredatorPaint Bar")]
public class PredatorBar : MonoBehaviour
{
    [Range(0, 1), SerializeField] float value = 1;
    [Tooltip("Time to run to a new value")] public float seconds = 0.25f;
    [Tooltip("Shows 'now / max' after Set(now, max)")] public TMP_Text label;
    [Header("Written by the importer")]
    public RectTransform fill;
    public Image art;
    public bool vertical;
    [Tooltip("The picture is uncovered instead of getting longer")] public bool clip;
    public float before, after, bleed;
    [Tooltip("A last bit stays this long, so that round ends do not leave the bar")] public float least;

    [Header("What was lost stays for a moment, then melts away")]
    public bool melts;
    [Tooltip("The filling behind, in another color")] public RectTransform ghost;
    public Image ghostArt;
    public float wait = 0.45f, melt = 0.5f;
    [Tooltip("Below this the bar beats red")] public float low = 0.3f;
    public PredatorFx.Kit kit = new PredatorFx.Kit();

    float shown = -1, start, time = 1;
    float hit = 9, trail, trailFrom, shaken, clock;
    RectTransform shape;
    PredatorFxCanvas masked, front;

    public float Value
    {
        get { return value; }
        set
        {
            float next = Mathf.Clamp01(value);
            if (next == this.value && shown >= 0) return;
            if (melts && shown >= 0 && next < this.value - 0.001f && isActiveAndEnabled && Application.isPlaying)
            {
                trailFrom = trail = Mathf.Max(trail, shown);
                hit = 0;
            }
            this.value = next;
            start = shown < 0 ? next : shown;
            time = seconds > 0 && isActiveAndEnabled && Application.isPlaying ? 0 : 1;
            if (time >= 1) Draw(next);
        }
    }

    public void Set(float now, float max)
    {
        Value = max > 0 ? now / max : 0;
        if (label != null) label.text = Mathf.CeilToInt(now).ToString("N0", CultureInfo.CurrentCulture) + " / " + Mathf.CeilToInt(max).ToString("N0", CultureInfo.CurrentCulture);
    }

    void OnEnable() { time = 1; hit = 9; trail = value; Draw(value); DrawTrail(); }
    void OnDisable()
    {
        Shake(0);
        if (front != null) { front.Hide(); masked.Hide(); }
    }
    void OnRectTransformDimensionsChange() { if (shown >= 0) Draw(shown); }

    void Update()
    {
        Run();
        if (melts && Application.isPlaying) Melt();
    }

    void Run()
    {
        if (time >= 1)
        {
            if (shown != value) Draw(value); // changed in the inspector or by an animation
            return;
        }
        time = Mathf.Min(1, time + Time.unscaledDeltaTime / (melts && value < start ? Mathf.Min(seconds, 0.12f) : seconds));
        float u = 1 - time;
        Draw(Mathf.Lerp(start, value, 1 - u * u * u));
    }

    void Melt()
    {
        hit += Time.unscaledDeltaTime;
        clock += Time.unscaledDeltaTime;
        if (trail > shown)
        {
            float t = Mathf.Clamp01((hit - wait) / Mathf.Max(0.01f, melt));
            trail = Mathf.Max(shown, Mathf.Lerp(trailFrom, value, PredatorFx.Smooth(t)));
        }
        else trail = shown;
        DrawTrail();
        Shake(hit < 1 ? Mathf.Sin(hit * 75) * 3 * Mathf.Exp(-9 * hit) : 0);
        if (hit > 1 && (value >= low || value <= 0)) { if (front != null) { front.Hide(); masked.Hide(); } return; }
        if (front == null)
        {
            shape = PredatorFxCanvas.Shape("Flash", transform, kit);
            masked = PredatorFxCanvas.Make("Light", shape, kit);
            front = PredatorFxCanvas.Make("Sparks", transform, kit);
        }
        masked.quads.Clear();
        front.quads.Clear();
        var size = ((RectTransform)transform).rect.size;
        int i = vertical ? 1 : 0;
        float end = before + shown * (size[i] - before - after) - size[i] / 2;
        PredatorFx.Melt(masked.quads, front.quads, clock, size.x, size.y, value < low ? value : 1, hit, kit.color, kit.flavor, vertical ? new Vector2(0, -end) : new Vector2(end, 0));
        masked.Show();
        front.Show();
    }

    void DrawTrail()
    {
        if (ghost == null) return;
        ghostArt.enabled = melts && trail > shown + 0.0005f;
        if (ghostArt.enabled) Place(ghost, ghostArt, trail);
    }

    void Shake(float to)
    {
        if (to == shaken) return;
        ((RectTransform)transform).anchoredPosition += new Vector2(to - shaken, 0);
        shaken = to;
    }

    /// Shows a value at once.
    public void Draw(float v)
    {
        shown = v;
        if (fill == null) return;
        Place(fill, art, v);
    }

    void Place(RectTransform fill, Image art, float v)
    {
        if (art != null) art.enabled = v > 0.0005f;
        Vector2 min = fill.anchorMin, max = fill.anchorMax, low = fill.offsetMin, high = fill.offsetMax;
        int i = vertical ? 1 : 0;
        var parent = fill.parent as RectTransform;
        float whole = parent != null ? parent.rect.size[i] - before - after : 0;
        float reach = clip ? 1 : whole > 0 ? Mathf.Max(v, Mathf.Min(1, least / whole)) : v;
        min[i] = 0;
        max[i] = reach;
        low[i] = before;
        high[i] = before - reach * (before + after);
        fill.anchorMin = min; fill.anchorMax = max; fill.offsetMin = low; fill.offsetMax = high;
        if (!clip || art == null) return;
        float size = vertical ? fill.rect.height : fill.rect.width;
        art.fillAmount = v <= 0 ? 0 : v >= 1 ? 1 : (bleed + v * size) / (size + 2 * bleed);
    }
}
`;

const TOGGLE = `${HEAD}using System;
using UnityEngine;
using UnityEngine.Events;
using UnityEngine.EventSystems;

/// Checkbox, switch or tab: On, onChanged(bool). Of tabs next to each other one is on, and only its page is shown.
[AddComponentMenu("UI/PredatorPaint Toggle")]
public class PredatorToggle : PredatorButton
{
    [Serializable] public class Changed : UnityEvent<bool> { }

    [SerializeField] bool on;
    [Tooltip("Like tabs: switching one on switches the others beside it off")] public bool oneOfMany;
    [Tooltip("Shown while this is on")] public GameObject page;
    public Changed onChanged = new Changed();
    [Tooltip("Written by the importer")] public GameObject[] marks = new GameObject[0];
    public RectTransform knob;

    float place = -1;
    protected override string Steady { get { return on ? "on" : null; } }

    public bool On { get { return on; } set { Set(value, true); } }

    /// tell = false changes it without calling onChanged, for loading saved settings.
    public void Set(bool value, bool tell)
    {
        if (value == on) return;
        on = value;
        if (on && oneOfMany && transform.parent != null)
            foreach (Transform other in transform.parent)
            {
                var t = other.GetComponent<PredatorToggle>();
                if (t != null && t != this && t.oneOfMany) t.Set(false, tell);
            }
        Show();
        if (isActiveAndEnabled) Refresh(false);
        if (tell) onChanged.Invoke(on);
    }

    void Flip() { if (IsActive() && IsInteractable() && !(on && oneOfMany)) On = !on; }
    public override void OnPointerClick(PointerEventData e) { if (e.button == PointerEventData.InputButton.Left) Flip(); base.OnPointerClick(e); }
    public override void OnSubmit(BaseEventData e) { Flip(); base.OnSubmit(e); }

    void Show()
    {
        foreach (var m in marks) if (m != null) m.SetActive(on);
        if (page != null) page.SetActive(on);
    }

    protected override void OnEnable()
    {
        base.OnEnable();
        Show();
        Place(on ? 1 : 0);
    }

    void LateUpdate()
    {
        float to = on ? 1 : 0;
        if (place != to) Place(Mathf.MoveTowards(place, to, seconds > 0 ? Time.unscaledDeltaTime / seconds : 1));
    }

    /// 0 = knob at the start, 1 = at the other end. As far from one end as it was drawn from the other.
    public void Place(float at)
    {
        foreach (var m in marks) if (m != null && !Application.isPlaying) m.SetActive(on);
        if (knob == null) { place = at; return; }
        if (gap < 0) gap = knob.offsetMin.x + knob.anchorMin.x * Whole;
        place = at;
        float size = knob.rect.width;
        float x = Mathf.Lerp(gap, Whole - gap - size, at * at * (3 - 2 * at));
        knob.anchoredPosition += new Vector2(x - knob.offsetMin.x - knob.anchorMin.x * Whole, 0);
    }
    [SerializeField, HideInInspector] float gap = -1;
    float Whole { get { return ((RectTransform)knob.parent).rect.width; } }
}
`;

const SLIDER = `${HEAD}using System;
using UnityEngine;
using UnityEngine.Events;
using UnityEngine.EventSystems;
using UnityEngine.UI;

/// Volume, brightness: slider.Value from 0 to 1, onChanged(float). Mouse, touch, keys and gamepad.
[AddComponentMenu("UI/PredatorPaint Slider")]
public class PredatorSlider : Selectable, IDragHandler, IInitializePotentialDragHandler
{
    [Serializable] public class Changed : UnityEvent<float> { }

    public Changed onChanged = new Changed();
    [Tooltip("How far one press of a key goes")] public float step = 0.05f;
    [Tooltip("Written by the importer")] public PredatorBar bar;
    public RectTransform knob;

    public float Value { get { return bar.Value; } set { Set(value, true); } }

    /// tell = false changes it without calling onChanged, for loading saved settings.
    public void Set(float value, bool tell)
    {
        value = Mathf.Clamp01(value);
        if (value == bar.Value) return;
        float smooth = bar.seconds;
        bar.seconds = 0; // stays under the finger
        bar.Value = value;
        bar.seconds = smooth;
        Place();
        if (tell) onChanged.Invoke(value);
    }

    float Room { get { return ((RectTransform)bar.transform).rect.width - bar.before - bar.after; } }

    public void Place()
    {
        if (knob == null) return;
        var r = ((RectTransform)bar.transform).rect;
        float x = bar.before + Room * bar.Value;
        var p = knob.localPosition;
        p.x = r.xMin + x + (knob.pivot.x - 0.5f) * knob.rect.width;
        knob.localPosition = p;
    }

    void Drag(PointerEventData e)
    {
        if (!IsActive() || !IsInteractable() || e.button != PointerEventData.InputButton.Left) return;
        var rt = (RectTransform)bar.transform;
        if (RectTransformUtility.ScreenPointToLocalPointInRectangle(rt, e.position, e.pressEventCamera, out Vector2 at) && Room > 0)
            Value = (at.x - rt.rect.xMin - bar.before) / Room;
    }

    public override void OnPointerDown(PointerEventData e) { base.OnPointerDown(e); Drag(e); }
    public void OnDrag(PointerEventData e) { Drag(e); }
    public void OnInitializePotentialDrag(PointerEventData e) { e.useDragThreshold = false; }
    public override void OnMove(AxisEventData e)
    {
        if (IsInteractable() && e.moveDir == MoveDirection.Left) Value -= step;
        else if (IsInteractable() && e.moveDir == MoveDirection.Right) Value += step;
        else base.OnMove(e);
    }
    protected override void OnRectTransformDimensionsChange()
    {
        base.OnRectTransformDimensionsChange();
        if (bar != null) Place();
    }
}
`;

const SAFE_AREA = `${HEAD}using System.Collections.Generic;
using UnityEngine;

/// Moves what hangs on an edge out of the notch and the rounded corners of phones. Backgrounds still reach the edge.
[AddComponentMenu("UI/PredatorPaint Safe Area")]
[RequireComponent(typeof(RectTransform))]
public class PredatorSafeArea : MonoBehaviour
{
    class Part { public RectTransform rt; public Vector2 min, max; }
    readonly List<Part> parts = new List<Part>();
    Rect last;
    Vector2 lastSize;

    void Start() { Apply(Screen.safeArea, new Vector2(Screen.width, Screen.height)); }
    void Update()
    {
        var size = new Vector2(Screen.width, Screen.height);
        if (Screen.safeArea != last || size != lastSize) Apply(Screen.safeArea, size);
    }

    /// Also for tests: a safe area in pixels of a display of this size.
    public void Apply(Rect safe, Vector2 display)
    {
        last = safe; lastSize = display;
        var whole = ((RectTransform)transform).rect.size;
        if (display.x <= 0 || display.y <= 0 || whole.x <= 0) return;
        var low = new Vector2(safe.xMin / display.x * whole.x, safe.yMin / display.y * whole.y);
        var high = new Vector2((display.x - safe.xMax) / display.x * whole.x, (display.y - safe.yMax) / display.y * whole.y);
        foreach (Transform child in transform)
        {
            var rt = child as RectTransform;
            if (rt == null || parts.Exists(p => p.rt == rt)) continue;
            parts.Add(new Part { rt = rt });
        }
        parts.RemoveAll(p => p.rt == null);
        foreach (var p in parts)
        {
            Vector2 min = Vector2.zero, max = Vector2.zero;
            for (int i = 0; i < 2; i++)
            {
                float a = p.rt.anchorMin[i], b = p.rt.anchorMax[i];
                bool full = a == 0 && b == 1 && Mathf.Abs(p.rt.offsetMin[i] - p.min[i]) < 1 && Mathf.Abs(p.rt.offsetMax[i] - p.max[i]) < 1;
                if (full) continue; // a background
                if (a == 0) min[i] = low[i];
                if (b == 1) max[i] = -high[i];
                if (a == b) min[i] = max[i] = a == 0 ? low[i] : a == 1 ? -high[i] : 0;
            }
            p.rt.offsetMin += min - p.min;
            p.rt.offsetMax += max - p.max;
            p.min = min; p.max = max;
        }
    }
}
`;

export const UNITY_UI_RUNTIME = [
  { filename: 'Runtime/PredatorButton.cs', content: BUTTON },
  { filename: 'Runtime/PredatorBar.cs', content: BAR },
  { filename: 'Runtime/PredatorToggle.cs', content: TOGGLE },
  { filename: 'Runtime/PredatorSlider.cs', content: SLIDER },
  { filename: 'Runtime/PredatorSafeArea.cs', content: SAFE_AREA },
  ...UNITY_FX_RUNTIME,
];
