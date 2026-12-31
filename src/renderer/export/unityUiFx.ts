/** The effects of uiFx.ts for Unity: the same formulas in C#, components to call from the game, two shaders. */
import type { SceneNode, UiFx } from '@shared/types/scene';
import { DICE, Flavor, RAYS_FROM, TEXTURES, everyOf, flavorOf, fxAtlas, lightOf, secondsOf, veilMap, veilOf } from '../engine/uiFx';
import { HALO_CORNER, HALO_SCALE, veilSize } from '../engine/uiFxCanvas';

const HEAD = '// Made by PredatorPaint. Every exported screen brings the same file: keep all screens of a game in one export folder.\n';

export const FX_LIGHT_SHADER = `// Made by PredatorPaint. Light and paint of the UI effects in one drawing: paint has u from 0 to 1, light from 2 to 3.
Shader "PredatorPaint/UI Light"
{
    Properties
    {
        [PerRendererData] _MainTex ("Pictures", 2D) = "white" {}
        _Color ("Tint", Color) = (1,1,1,1)
        [HideInInspector] _StencilComp ("Stencil Comparison", Float) = 8
        [HideInInspector] _Stencil ("Stencil ID", Float) = 0
        [HideInInspector] _StencilOp ("Stencil Operation", Float) = 0
        [HideInInspector] _StencilWriteMask ("Stencil Write Mask", Float) = 255
        [HideInInspector] _StencilReadMask ("Stencil Read Mask", Float) = 255
        [HideInInspector] _ColorMask ("Color Mask", Float) = 15
    }
    SubShader
    {
        Tags { "Queue"="Transparent" "IgnoreProjector"="True" "RenderType"="Transparent" "PreviewType"="Plane" }
        Stencil { Ref [_Stencil] Comp [_StencilComp] Pass [_StencilOp] ReadMask [_StencilReadMask] WriteMask [_StencilWriteMask] }
        Cull Off Lighting Off ZWrite Off
        ZTest [unity_GUIZTestMode]
        Blend One OneMinusSrcAlpha
        ColorMask [_ColorMask]
        Pass
        {
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma target 2.0
            #include "UnityCG.cginc"
            #include "UnityUI.cginc"
            #pragma multi_compile_local _ UNITY_UI_CLIP_RECT
            struct appdata { float4 vertex : POSITION; fixed4 color : COLOR; float2 uv : TEXCOORD0; UNITY_VERTEX_INPUT_INSTANCE_ID };
            struct v2f { float4 vertex : SV_POSITION; fixed4 color : COLOR; float2 uv : TEXCOORD0; float4 world : TEXCOORD1; UNITY_VERTEX_OUTPUT_STEREO };
            sampler2D _MainTex; fixed4 _Color; float4 _ClipRect;
            v2f vert(appdata v)
            {
                v2f o; UNITY_SETUP_INSTANCE_ID(v); UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO(o);
                o.world = v.vertex; o.vertex = UnityObjectToClipPos(v.vertex); o.uv = v.uv; o.color = v.color * _Color; return o;
            }
            fixed4 frag(v2f i) : SV_Target
            {
                float light = step(1.5, i.uv.x);
                fixed4 c = tex2D(_MainTex, float2(i.uv.x - 2 * light, i.uv.y)) * i.color;
                #ifdef UNITY_UI_CLIP_RECT
                c.a *= UnityGet2DClipping(i.world.xy, _ClipRect);
                #endif
                return fixed4(c.rgb * c.a, c.a * (1 - light));
            }
            ENDCG
        }
    }
}
`;

export const FX_VEIL_SHADER = `// Made by PredatorPaint. Covers the display in the order that the picture tells: dark first, bright last.
Shader "PredatorPaint/UI Veil"
{
    Properties
    {
        [PerRendererData] _MainTex ("Order", 2D) = "black" {}
        _Veil ("Veil", Color) = (0,0,0,1)
        _Edge ("Edge", Color) = (1,1,1,1)
        _Cover ("Covered", Range(0,1)) = 1
        _Soft ("Width of the edge", Float) = 0.1
        _Clean ("Softness of the edge", Float) = 0.02
        _Hard ("Edge in one color", Float) = 0
        _Fade ("Only fade", Float) = 0
        [HideInInspector] _StencilComp ("Stencil Comparison", Float) = 8
        [HideInInspector] _Stencil ("Stencil ID", Float) = 0
        [HideInInspector] _StencilOp ("Stencil Operation", Float) = 0
        [HideInInspector] _StencilWriteMask ("Stencil Write Mask", Float) = 255
        [HideInInspector] _StencilReadMask ("Stencil Read Mask", Float) = 255
        [HideInInspector] _ColorMask ("Color Mask", Float) = 15
    }
    SubShader
    {
        Tags { "Queue"="Transparent" "IgnoreProjector"="True" "RenderType"="Transparent" "PreviewType"="Plane" }
        Stencil { Ref [_Stencil] Comp [_StencilComp] Pass [_StencilOp] ReadMask [_StencilReadMask] WriteMask [_StencilWriteMask] }
        Cull Off Lighting Off ZWrite Off
        ZTest [unity_GUIZTestMode]
        Blend SrcAlpha OneMinusSrcAlpha
        ColorMask [_ColorMask]
        Pass
        {
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma target 2.0
            #include "UnityCG.cginc"
            struct appdata { float4 vertex : POSITION; float2 uv : TEXCOORD0; UNITY_VERTEX_INPUT_INSTANCE_ID };
            struct v2f { float4 vertex : SV_POSITION; float2 uv : TEXCOORD0; UNITY_VERTEX_OUTPUT_STEREO };
            sampler2D _MainTex; fixed4 _Veil, _Edge; float _Cover, _Soft, _Clean, _Hard, _Fade;
            v2f vert(appdata v) { v2f o; UNITY_SETUP_INSTANCE_ID(v); UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO(o); o.vertex = UnityObjectToClipPos(v.vertex); o.uv = v.uv; return o; }
            fixed4 frag(v2f i) : SV_Target
            {
                if (_Fade > 0.5) return fixed4(_Veil.rgb, _Cover);
                float d = _Cover * (1 + _Soft + _Clean) - tex2D(_MainTex, i.uv).r;
                float inside = saturate((d - _Clean) / _Soft);
                float k = _Hard > 0.5 ? step(1, inside) : 1 - (1 - inside) * (1 - inside);
                return fixed4(lerp(_Edge.rgb, _Veil.rgb, k), saturate(d / _Clean));
            }
            ENDCG
        }
    }
}
`;

const f = (v: number) => `${v}f`;

const MATH = `${HEAD}using System;
using System.Collections.Generic;
using UnityEngine;

/// The effects of the studio as functions of time. x and y from the middle of the part, y down, turns clockwise.
public static class PredatorFx
{
    public struct Quad { public int tex; public float x, y, w, h, rot, a, nine; public Color color; public bool light; }
    public const int ${TEXTURES.map((t, i) => `${t === 'halo' ? 'HaloFrame' : t[0].toUpperCase() + t.slice(1)} = ${i}`).join(', ')};
    public const int Soft = 0, Toon = 1, Tech = 2;
    const float PI = Mathf.PI, TAU = Mathf.PI * 2;

    /// Pictures and shape that an effect uses. Written by the importer.
    [Serializable] public class Kit
    {
        public Texture2D pictures;
        public Material light;
        [Tooltip("0 painted light, 1 cartoon, 2 lines of light")] public int flavor;
        public Color color = Color.white;
        [Tooltip("Light on the part ends at this shape; empty = its box")] public Sprite shape;
    }

    static readonly float[] dice = { ${DICE.map(f).join(', ')} };
    static float Dice(int i) { return dice[((i % 32) + 32) % 32]; }
    public static float Smooth(float v) { v = Mathf.Clamp01(v); return v * v * (3 - 2 * v); }
    public static float Out3(float v) { v = 1 - Mathf.Clamp01(v); return 1 - v * v * v; }
    public static float Back(float v) { float u = Mathf.Clamp01(v) - 1; return 1 + 2.7f * u * u * u + 1.7f * u * u; }
    static float Mod(float a, float b) { return a - Mathf.Floor(a / b) * b; }
    static float Sin(float v) { return Mathf.Sin(v); }
    static Color Hex(int rgb) { return new Color((rgb >> 16 & 255) / 255f, (rgb >> 8 & 255) / 255f, (rgb & 255) / 255f); }

    static Quad Q(int tex, float x, float y, float w, float h, float rot, Color color, float a, bool light)
    {
        return new Quad { tex = tex, x = x, y = y, w = w, h = h, rot = rot, color = color, a = Mathf.Clamp01(a), light = light };
    }
    static Quad Halo(float w, float h, float pad, Color color, float a, bool light) { var q = Q(HaloFrame, 0, 0, w + 2 * pad, h + 2 * pad, 0, color, a, light); q.nine = pad; return q; }

    static void Glint(List<Quad> to, float x, float y, float size, float rot, Color color, float a, int f)
    {
        if (a <= 0.01f || size <= 0.5f) return;
        to.Add(Q(Star, x, y, size, size, rot, f == Toon ? Hex(0xfff6c0) : color, a, f != Toon));
        if (f != Toon) to.Add(Q(Star, x, y, size * 0.55f, size * 0.55f, rot, Color.white, a, true));
    }

    static readonly Color[] confetti = { Hex(0xffd23c), Hex(0xff5a7a), Hex(0x5ad0ff), Hex(0x7be36a) };

    /// Flash, ring and sparks. u = size of the thing, t = seconds since it went off.
    public static void Burst(List<Quad> to, float t, float u, Color color, int f, float strength = 1, int seed = 0)
    {
        if (t < 0 || t > 0.9f) return;
        bool light = f != Toon;
        var main = light ? color : Color.white;
        if (t < 0.32f) to.Add(Q(Glow, 0, 0, u * 2.6f, u * 2.6f, 0, main, Mathf.Pow(1 - t / 0.32f, 1.5f) * 0.95f * strength, light));
        if (t < 0.5f)
        {
            float s = u * (0.7f + 2 * Out3(t / 0.5f));
            to.Add(Q(Ring, 0, 0, s, s, 0, main, (1 - t / 0.5f) * 0.9f * strength, light));
        }
        int n = Mathf.FloorToInt(8 + 6 * strength + 0.5f);
        for (int i = 0; i < n; i++)
        {
            float life = 0.45f + 0.4f * Dice(i + seed);
            if (t > life) continue;
            float p = t / life, turn = (i + 0.7f * Dice(i * 3 + seed)) * (TAU / n);
            float far = u * (0.35f + (0.75f + 0.75f * Dice(i * 5 + 1 + seed)) * Out3(p));
            float x = Mathf.Cos(turn) * far, y = Sin(turn) * far + (f == Toon ? 0.9f : 0.35f) * u * p * p;
            if (f == Toon) to.Add(Q(Bit, x, y, u * 0.17f, u * 0.17f, turn * 57 + t * 500, confetti[i % 4], (1 - p) * 3, false));
            else
            {
                float lengthy = u * (0.34f - 0.2f * p) * (0.7f + 0.6f * Dice(i + 9));
                to.Add(Q(f == Tech ? Bit : Spark, x, y, f == Tech ? u * 0.08f : lengthy, u * 0.08f, f == Tech ? 0 : turn * 180 / PI, i % 3 != 0 ? color : Color.white, (1 - p) * 1.2f, true));
            }
        }
    }

    public static void RaysOf(List<Quad> to, float t, float u, Color color, int f, float a)
    {
        if (t < 0 || a <= 0) return;
        float grow = Back(t / 0.5f);
        bool light = f != Toon;
        to.Add(Q(Rays, 0, 0, u * 3.4f * grow, u * 3.4f * grow, t * 14, light ? color : Hex(0xffdf4a), a * 0.8f, light));
        to.Add(Q(Rays, 0, 0, u * 2.6f * grow, u * 2.6f * grow, -t * 9 + 40, light ? color : Color.white, a * 0.35f, light));
        if (light) to.Add(Q(Glow, 0, 0, u * 2.2f * grow, u * 2.2f * grow, 0, color, a * 0.5f, true));
    }

    static void Sweep(List<Quad> masked, List<Quad> front, float t, float w, float h, Color color, int f, float seconds, float strength, bool glints)
    {
        float p = t / seconds;
        if (p >= 0 && p <= 1)
        {
            float e = p * 0.6f + Smooth(p) * 0.4f, a = Mathf.Sqrt(Mathf.Max(0, Sin(PI * p))) * strength;
            if (f == Tech) masked.Add(Q(Band, 0, -h * 0.9f + 1.8f * h * e, h * 0.9f, w * 1.3f, 90, color, a * 0.7f, true));
            else
            {
                float bw = Mathf.Max(24, Mathf.Min(w * 0.9f, h * 1.5f));
                masked.Add(Q(Band, -w / 2 - bw + (w + 2 * bw) * e, 0, bw, h * 2.4f, 22, color, a * (f == Toon ? 0.75f : 0.62f), f != Toon));
            }
        }
        float q = (t - seconds * 0.72f) / 0.5f, u = Mathf.Min(w, h);
        if (glints && q > 0 && q < 1) Glint(front, w / 2 - u * 0.14f, -h / 2 + u * 0.12f, Mathf.Max(18, Mathf.Min(90, u * 1.05f)) * Sin(PI * q), 40 * q - 20, color, Sin(PI * q) * strength, f);
    }

    public static void Shine(List<Quad> masked, List<Quad> front, float t, float w, float h, Color color, int f, float every, float seconds, float strength)
    {
        if (t >= 0) Sweep(masked, front, Mod(t, every), w, h, color, f, seconds, strength, true);
    }

    /// A rare thing: its border breathes, glints wander along it, dust rises.
    public static void GlowOf(List<Quad> masked, List<Quad> front, float t, float w, float h, Color color, int f, float every, float seconds, float k)
    {
        if (t < 0) return;
        float u = Mathf.Min(w, h), breath = 0.5f - 0.5f * Mathf.Cos(TAU * t / seconds), pad = u * (0.2f + 0.1f * breath);
        var halo = Halo(w, h, pad, color, (0.35f + 0.6f * breath) * k, f != Toon);
        if (f == Toon) halo.a *= 0.8f;
        front.Add(halo);
        int n = Mathf.FloorToInt(2 + 3 * k + 0.5f);
        for (int i = 0; i < n; i++)
        {
            float cycle = 1.5f + 0.7f * Dice(i * 7), at = t / cycle + Dice(i), q = Mod(at, 1) / 0.6f;
            if (q >= 1) continue;
            int round = Mathf.FloorToInt(at);
            float along = Mod(Dice(i * 5 + round * 3) + (float)i / n, 1) * 4;
            int side = Mathf.FloorToInt(along);
            float s = along - side - 0.5f;
            float x = side == 0 ? s * w : side == 1 ? w / 2 : side == 2 ? -s * w : -w / 2;
            float y = side == 0 ? -h / 2 : side == 1 ? s * h : side == 2 ? h / 2 : -s * h;
            Glint(front, x * 0.94f, y * 0.94f, u * (0.32f + 0.26f * Dice(i + round)) * Sin(PI * q), q * 45, color, Sin(PI * q) * Mathf.Min(1, 0.6f + 0.4f * k), f);
        }
        if (f != Toon) for (int i = 0; i < 5; i++)
        {
            float q = Mod(t / (1.8f + Dice(i * 3 + 2)) + Dice(i + 4), 1), size = u * (0.05f + 0.05f * Dice(i * 2));
            front.Add(Q(Bit, (Dice(i * 9 + 1) - 0.5f) * w * 0.9f + Sin(t * 2 + i) * u * 0.04f, h * (0.5f - 0.95f * q), size, size, 0, color, Sin(PI * q) * 0.9f * k, true));
        }
        Sweep(masked, front, Mod(t + 1, every), w, h, color, f, 0.8f, 0.7f * k, false);
    }

    public struct Pose { public float scaleX, scaleY, a, dx, dy, rot; public bool before, done; }

    /// How a part comes in. Returns where it is now and adds its light.
    public static Pose Reveal(string way, List<Quad> back, List<Quad> front, float t, float w, float h, float seconds, Color color, int f, float k, Vector2 from, int seed)
    {
        float p = Mathf.Clamp01(t / seconds), after = t - seconds, u = Mathf.Min(w, h), hit = t - seconds * 0.45f;
        var o = new Pose { scaleX = 1, scaleY = 1, a = t < 0 && way != "chest" ? 0 : 1, done = t >= seconds };
        if (t >= 0 || way == "chest") switch (way)
        {
            case "pop": o.scaleX = o.scaleY = Mathf.Max(0.01f, Back(p)); o.a = Mathf.Clamp01(p * 4); break;
            case "stamp":
                o.scaleX = o.scaleY = after > 0 ? 1 - 0.13f * Mathf.Exp(-9 * after) * Mathf.Cos(26 * after) : 2.5f - 1.5f * p * p;
                o.a = Mathf.Clamp01(p * 2.5f);
                hit = after;
                break;
            case "rise": o.dy = (1 - Out3(p)) * 30; o.a = Smooth(p); break;
            case "unfold": o.scaleY = Mathf.Max(0.01f, Back(p)); o.a = Mathf.Clamp01(p * 4); break;
            case "fly":
            {
                float e = Smooth(p) * 0.5f + Out3(p) * 0.5f;
                o.dx = (1 - e) * from.x;
                o.dy = (1 - e) * from.y - Sin(PI * e) * u * 0.9f;
                o.scaleX = o.scaleY = 0.15f + 0.85f * Back(p);
                o.rot = (1 - e) * (from.x < 0 ? -160 : 160);
                o.a = Mathf.Clamp01(p * 6);
                hit = after + 0.06f;
                break;
            }
            case "chest":
            {
                float s = Mathf.Clamp01(t / seconds);
                o.before = t < seconds;
                if (o.before)
                {
                    o.rot = Sin(t * 44) * 5 * s * s;
                    o.dx = Sin(t * 57) * u * 0.02f * s;
                    o.scaleX = 1 + 0.08f * s * s;
                    o.scaleY = 1 - 0.1f * s * s;
                    if (t > 0) back.Add(Q(Glow, 0, 0, u * 1.9f, u * 1.9f, 0, color, 0.55f * s * s, f != Toon));
                }
                else
                {
                    float b = 0.3f * Mathf.Exp(-7 * after) * Mathf.Cos(18 * after);
                    o.scaleX = 1 - b * 0.6f;
                    o.scaleY = 1 + b;
                }
                hit = after;
                break;
            }
        }
        if (k > 0)
        {
            Burst(front, hit, u, color, f, k, seed);
            if (k >= ${f(RAYS_FROM)}) RaysOf(back, hit, u, color, f, k * 0.75f);
        }
        return o;
    }

    /// Sparks where a bar was cut, a red pulse when little is left. at = end of the filling from the middle.
    public static void Melt(List<Quad> masked, List<Quad> front, float time, float w, float h, float value, float hit, Color color, int f, Vector2 at)
    {
        float u = Mathf.Min(w, h);
        int first = front.Count;
        Burst(front, hit, u * 0.9f, color, f, 0.5f, 3);
        for (int i = first; i < front.Count; i++) { var q = front[i]; q.x += at.x; q.y += at.y; front[i] = q; }
        if (hit < 0.14f) masked.Add(Q(Glow, 0, 0, w + 8 * u, h + 8 * u, 0, Color.white, (1 - hit / 0.14f) * 0.65f, true));
        if (value >= 0.3f || value <= 0) return;
        float beat = Mathf.Max(0, Sin(time * 7));
        front.Add(Halo(w, h, u * 0.65f, Hex(0xff2a2a), 0.25f + 0.7f * beat * beat, f != Toon));
    }

    /// Returns the share of the clock that is still dark.
    public static float Cooldown(List<Quad> masked, List<Quad> front, float since, float total, float w, float h, Color color, int f)
    {
        float left = since < 0 ? 0 : Mathf.Clamp01(1 - since / total), u = Mathf.Min(w, h);
        if (left > 0)
        {
            float turn = (1 - left) * TAU - PI / 2, far = u * 0.72f;
            masked.Add(Q(Spark, Mathf.Cos(turn) * far * 0.5f, Sin(turn) * far * 0.5f, far, u * 0.13f, turn * 180 / PI, color, 0.95f, f != Toon));
        }
        else if (since >= 0)
        {
            float t = since - total;
            if (t < 0.35f) masked.Add(Q(Glow, 0, 0, w * 2.6f, h * 2.6f, 0, Color.white, (1 - t / 0.35f) * 0.95f, true));
            Burst(front, t, u * 0.75f, color, f, 0.6f, 5);
            if (t < 0.6f) front.Add(Halo(w, h, u * 0.25f, color, 1 - t / 0.6f, f != Toon));
        }
        return left;
    }

    public static float LifeOf(int kind) { return kind == 1 ? 1.25f : kind == 2 ? 1.2f : kind == 3 ? 0.85f : 0.95f; }

    /// Way of a damage number: 0 hit, 1 crit, 2 heal, 3 miss.
    public static Pose Number(int kind, float t, float side)
    {
        float life = LifeOf(kind);
        var o = new Pose { scaleX = 1, scaleY = 1, a = t < 0 || t > life ? 0 : 1 - Smooth((t - life * 0.65f) / (life * 0.35f)) };
        float big = kind == 2 ? 1.25f : kind == 3 ? 1.1f : 1.45f, s = t < 0.09f ? 0.4f + (big - 0.4f) * (t / 0.09f) : 1 + (big - 1) * Mathf.Exp(-13 * (t - 0.09f));
        if (kind == 1)
        {
            float land = t - 0.12f;
            o.dx = land > 0 ? Sin(land * 85) * 7 * Mathf.Exp(-8 * land) : 0;
            o.dy = -34 * Out3(t / life);
            o.rot = -6 * side;
            s = land < 0 ? 2.8f - 1.8f * (t / 0.12f) * (t / 0.12f) : 1 + 0.2f * Mathf.Exp(-7 * land) * Mathf.Cos(28 * land);
            o.a *= Mathf.Clamp01(t / 0.05f);
        }
        else if (kind == 2) { o.dx = Sin(t * 5) * 6; o.dy = -70 * Out3(t / life); }
        else if (kind == 3) { o.dx = side * 40 * Out3(t / life); o.dy = -16 * Out3(t / life); o.rot = side * 8; o.a *= 0.9f; }
        else { o.dx = side * 74 * t; o.dy = -190 * t + 200 * t * t; }
        o.scaleX = o.scaleY = s;
        return o;
    }

    public static void NumberLight(List<Quad> to, int kind, float t, float size, int f)
    {
        bool light = f != Toon;
        if (kind == 1 && t >= 0.1f && t < 0.75f)
        {
            float p = (t - 0.1f) / 0.65f, s = size * (2.4f + 1.5f * Out3(p * 2.5f));
            to.Add(Q(Bang, 0, 0, s * 1.5f, s, p * 8 - 4, light ? Hex(0xff5a1c) : Hex(0xff3b30), (1 - p) * 1.4f, light));
            if (light) to.Add(Q(Glow, 0, 0, s * 1.7f, s * 1.2f, 0, Hex(0xff3a10), (1 - p) * 0.7f, true));
            Burst(to, t - 0.1f, size * 1.1f, light ? Hex(0xffb04a) : Hex(0xffd23c), f, 0.7f, 11);
        }
        if (kind == 2) for (int i = 0; i < 5; i++)
        {
            float p = (t - i * 0.08f) / 0.8f;
            if (p <= 0 || p >= 1) continue;
            Glint(to, (Dice(i * 3) - 0.5f) * size * 3, size * (0.7f - 1.6f * p), size * 0.5f * Sin(PI * p), 0, Hex(0x5dff8c), Sin(PI * p), f);
        }
    }

    /// "1.250" while it counts up. Times such as 04:32 and words stay as they are.
    public static string Count(string text, float p)
    {
        if (p >= 1) return text;
        var m = System.Text.RegularExpressions.Regex.Match(text, @"^([^\\d:]*)(\\d[\\d.,]*)([^\\d:]*)$");
        if (!m.Success) return text;
        string digits = m.Groups[2].Value;
        var mark = System.Text.RegularExpressions.Regex.Match(digits, @"[.,](?=\\d{3}(\\D|$))");
        if (!mark.Success && digits.IndexOfAny(new[] { '.', ',' }) >= 0) return text;
        if (!double.TryParse(digits.Replace(".", "").Replace(",", ""), out double whole)) return text;
        string now = Math.Floor(whole * Out3(p) + 0.5).ToString("0");
        if (mark.Success) now = System.Text.RegularExpressions.Regex.Replace(now, @"\\B(?=(\\d{3})+$)", mark.Value);
        return m.Groups[1].Value + now + m.Groups[3].Value;
    }
}
`;

const CANVAS = `${HEAD}using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;

/// Draws the pictures of an effect in one go. Made by the other components while the game runs.
[AddComponentMenu("")]
[RequireComponent(typeof(CanvasRenderer))]
public class PredatorFxCanvas : MaskableGraphic
{
    public Texture2D pictures;
    public readonly List<PredatorFx.Quad> quads = new List<PredatorFx.Quad>();
    bool filled;

    public override Texture mainTexture { get { return pictures != null ? pictures : s_WhiteTexture; } }

    /// Call after changing quads.
    public void Show()
    {
        if (quads.Count == 0 && !filled) return;
        filled = quads.Count > 0;
        SetVerticesDirty();
    }
    public void Hide() { quads.Clear(); Show(); }

    static RectTransform Child(string name, Transform parent, bool first)
    {
        var rt = (RectTransform)new GameObject(name, typeof(RectTransform)).transform;
        rt.SetParent(parent, false);
        if (first) rt.SetAsFirstSibling();
        rt.anchorMin = Vector2.zero; rt.anchorMax = Vector2.one;
        rt.offsetMin = rt.offsetMax = Vector2.zero;
        rt.gameObject.layer = parent.gameObject.layer;
        return rt;
    }

    public static PredatorFxCanvas Make(string name, Transform parent, PredatorFx.Kit kit, bool first = false)
    {
        var c = Child(name, parent, first).gameObject.AddComponent<PredatorFxCanvas>();
        c.raycastTarget = false;
        c.pictures = kit.pictures;
        c.material = kit.light;
        return c;
    }

    /// Everything inside ends at the shape of the part.
    public static RectTransform Shape(string name, Transform parent, PredatorFx.Kit kit)
    {
        var rt = Child(name, parent, false);
        var img = rt.gameObject.AddComponent<Image>();
        img.sprite = kit.shape;
        if (kit.shape != null && kit.shape.border != Vector4.zero) img.type = Image.Type.Sliced;
        img.raycastTarget = false;
        rt.gameObject.AddComponent<Mask>().showMaskGraphic = false;
        return rt;
    }

    protected override void OnPopulateMesh(VertexHelper vh)
    {
        vh.Clear();
        var mid = rectTransform.rect.center;
        foreach (var q in quads)
        {
            if (q.a <= 0.004f) continue;
            Color c = q.color * color;
            c.a = q.a * color.a;
            float turn = -q.rot * Mathf.Deg2Rad, cos = Mathf.Cos(turn), sin = Mathf.Sin(turn);
            Vector2 at = mid + new Vector2(q.x, -q.y);
            if (q.nine <= 0) { Piece(vh, q, at, cos, sin, c, -q.w / 2, -q.h / 2, q.w / 2, q.h / 2, 0, 0, 1, 1); continue; }
            float k = Mathf.Min(q.nine * ${f(HALO_SCALE)}, Mathf.Min(q.w, q.h) / 2);
            float[] xs = { -q.w / 2, -q.w / 2 + k, q.w / 2 - k, q.w / 2 }, ys = { -q.h / 2, -q.h / 2 + k, q.h / 2 - k, q.h / 2 }, us = { 0, ${f(HALO_CORNER)}, ${f(1 - HALO_CORNER)}, 1 };
            for (int j = 0; j < 3; j++) for (int i = 0; i < 3; i++)
                if (xs[i + 1] > xs[i] && ys[j + 1] > ys[j]) Piece(vh, q, at, cos, sin, c, xs[i], ys[j], xs[i + 1], ys[j + 1], us[i], us[j], us[i + 1], us[j + 1]);
        }
    }

    // The sheet has four pictures in a row, the first at the top left.
    static void Piece(VertexHelper vh, PredatorFx.Quad q, Vector2 at, float cos, float sin, Color c, float x0, float y0, float x1, float y1, float u0, float v0, float u1, float v1)
    {
        const float edge = 1f / 512;
        float left = (q.tex % 4) * 0.25f, top = 1 - (q.tex / 4) * 0.25f, more = q.light ? 2 : 0;
        int n = vh.currentVertCount;
        for (int i = 0; i < 4; i++)
        {
            float x = i == 1 || i == 2 ? x1 : x0, y = i >= 2 ? y1 : y0;
            float u = Mathf.Clamp((i == 1 || i == 2 ? u1 : u0), edge, 1 - edge), v = Mathf.Clamp((i >= 2 ? v1 : v0), edge, 1 - edge);
            vh.AddVert(at + new Vector2(x * cos + y * sin, x * sin - y * cos), c, new Vector4(left + u * 0.25f + more, top - v * 0.25f));
        }
        vh.AddTriangle(n, n + 1, n + 2);
        vh.AddTriangle(n + 2, n + 3, n);
    }
}
`;

const GLINT = `${HEAD}using UnityEngine;
using UnityEngine.UI;

/// Light that runs over a button (shine), or the glow of a rare thing (glow). Switch it off with enabled = false.
[AddComponentMenu("UI/PredatorPaint Glint")]
public class PredatorGlint : MonoBehaviour
{
    [Tooltip("shine or glow")] public string kind = "shine";
    [Tooltip("Seconds from one time to the next")] public float every = 4;
    [Tooltip("shine: how long the light runs; glow: one breath")] public float seconds = 0.8f;
    public float delay, strength = 1;
    public PredatorFx.Kit kit = new PredatorFx.Kit();

    PredatorFxCanvas masked, front;
    RectTransform shape;
    Selectable button;
    PredatorReveal reveal;
    float time;

    public Color Color { get { return kit.color; } set { kit.color = value; } }
    /// The light runs now.
    public void Play() { time = delay; }

    void OnEnable()
    {
        time = 0;
        if (shape == null)
        {
            shape = PredatorFxCanvas.Shape("Light", transform, kit);
            masked = PredatorFxCanvas.Make("Band", shape, kit);
            front = PredatorFxCanvas.Make("Glints", transform, kit);
            button = GetComponent<Selectable>();
            var up = transform.parent != null ? transform.parent.parent : null;
            reveal = up != null ? up.GetComponent<PredatorReveal>() : null;
        }
        shape.gameObject.SetActive(true);
        front.gameObject.SetActive(true);
    }
    void OnDisable()
    {
        if (shape != null) shape.gameObject.SetActive(false);
        if (front != null) front.gameObject.SetActive(false);
    }

    void Update()
    {
        time += Time.unscaledDeltaTime;
        masked.quads.Clear();
        front.quads.Clear();
        bool here = (button == null || button.IsInteractable()) && (reveal == null || reveal.Done);
        var size = ((RectTransform)transform).rect.size;
        if (here && kind == "glow") PredatorFx.GlowOf(masked.quads, front.quads, time - delay, size.x, size.y, kit.color, kit.flavor, every, seconds, strength);
        else if (here) PredatorFx.Shine(masked.quads, front.quads, time - delay, size.x, size.y, kit.color, kit.flavor, every, seconds, strength);
        masked.Show();
        front.Show();
    }
}
`;

const REVEAL = `${HEAD}using System.Collections.Generic;
using TMPro;
using UnityEngine;
using UnityEngine.Events;

/// Lets a part come in when its screen opens: pop, stamp, rise, unfold, fly, chest, count. Play() shows it again, Skip() ends it.
[AddComponentMenu("UI/PredatorPaint Reveal")]
public class PredatorReveal : MonoBehaviour
{
    public string way = "pop";
    public float delay, seconds = 0.36f;
    [Tooltip("Sparks when it lands; from 0.75 on also rays behind it")] public float strength;
    [Tooltip("fly: where it comes from, y down")] public Vector2 from;
    public bool playWhenShown = true;
    public UnityEvent onDone = new UnityEvent();
    public PredatorFx.Kit kit = new PredatorFx.Kit();
    [Header("Written by the importer")]
    public RectTransform pose;
    public CanvasGroup group;
    [Tooltip("chest: before and after it opens")] public GameObject closed, open;
    [Tooltip("count: the text with the number")] public TMP_Text number;

    PredatorFxCanvas back, front;
    readonly List<PredatorFx.Quad> none = new List<PredatorFx.Quad>();
    float time;
    bool playing, said;
    string full, shown;

    public bool Done { get { return !playing || time - delay >= seconds; } }
    public void Play() { time = 0; playing = true; said = false; Apply(); }
    /// The player does not want to wait.
    public void Skip() { if (!Done) { time = delay + seconds; Apply(); } }
    /// All parts of a screen at once: PredatorReveal.SkipAll(screen).
    public static void SkipAll(GameObject screen) { foreach (var r in screen.GetComponentsInChildren<PredatorReveal>()) r.Skip(); }

    void OnEnable() { if (playWhenShown) Play(); }
    void OnDisable()
    {
        if (number != null && full != null && number.text == shown) number.text = full;
        full = shown = null;
    }

    void Update()
    {
        if (!playing) return;
        time += Time.unscaledDeltaTime;
        Apply();
    }

    void Apply()
    {
        if (strength > 0 || way == "chest")
        {
            if (back == null)
            {
                back = PredatorFxCanvas.Make("Rays", transform, kit, true);
                front = PredatorFxCanvas.Make("Sparks", transform, kit);
            }
            back.quads.Clear();
            front.quads.Clear();
        }
        var size = ((RectTransform)transform).rect.size;
        float t = time - delay;
        var p = PredatorFx.Reveal(way, back != null ? back.quads : none, front != null ? front.quads : none, t, size.x, size.y, seconds, kit.color, kit.flavor, strength, from, Mathf.FloorToInt(delay * 10 + 0.5f));
        none.Clear();
        if (back != null) { back.Show(); front.Show(); }
        pose.localScale = new Vector3(p.scaleX, p.scaleY, 1);
        pose.localEulerAngles = new Vector3(0, 0, -p.rot);
        pose.anchoredPosition = new Vector2(p.dx, -p.dy);
        group.alpha = p.a;
        group.blocksRaycasts = p.done;
        if (closed != null) closed.SetActive(p.before);
        if (open != null) open.SetActive(!p.before);
        if (way == "count" && number != null)
        {
            // A number that the game writes in the meantime becomes the new goal.
            if (full == null || number.text != shown) full = number.text;
            number.text = shown = PredatorFx.Count(full, t / seconds);
        }
        if (!p.done || said) return;
        said = true;
        onDone.Invoke();
        if (strength <= 0) playing = false;
    }
}
`;

const COOLDOWN = `${HEAD}using System.Collections.Generic;
using System.Globalization;
using TMPro;
using UnityEngine;
using UnityEngine.Events;
using UnityEngine.UI;

/// Clock over a skill. A click on it calls onUse and starts the clock, or start it yourself: Use(5). Ready tells whether it can be used.
[AddComponentMenu("UI/PredatorPaint Cooldown")]
public class PredatorCooldown : MonoBehaviour
{
    public float seconds = 5;
    [Tooltip("A click uses the skill when it is ready")] public bool useOnClick = true;
    [Tooltip("Stops while the game is paused (Time.timeScale)")] public bool gameTime = true;
    public UnityEvent onUse = new UnityEvent(), onReady = new UnityEvent();
    public TMP_Text label;
    public PredatorFx.Kit kit = new PredatorFx.Kit();

    PredatorFxCanvas masked, front;
    Image dark;
    Button button;
    float since = -1, total = 1;
    static Sprite white;

    public float Left { get { return since < 0 ? 0 : Mathf.Max(0, total - since); } }
    public bool Ready { get { return Left <= 0; } }
    public void Use() { Use(seconds); }
    public void Use(float duration) { total = Mathf.Max(0.01f, duration); since = 0; Apply(); }
    /// Ready at once, for a potion that resets skills.
    public void Finish() { if (!Ready) { since = total; onReady.Invoke(); Apply(); } }

    void OnEnable()
    {
        button = GetComponent<Button>();
        if (button != null) button.onClick.AddListener(Clicked);
        Apply();
    }
    void OnDisable() { if (button != null) button.onClick.RemoveListener(Clicked); }
    void Clicked() { if (useOnClick && Ready) { Use(); onUse.Invoke(); } }

    void Update()
    {
        if (since < 0) return;
        bool before = Ready;
        since += gameTime ? Time.deltaTime : Time.unscaledDeltaTime;
        if (!before && Ready) onReady.Invoke();
        Apply();
        if (since > total + 1) since = -1;
    }

    void Apply()
    {
        if (dark == null)
        {
            if (since < 0) { if (label != null) label.gameObject.SetActive(false); return; }
            var shape = PredatorFxCanvas.Shape("Clock", transform, kit);
            if (white == null) white = Sprite.Create(Texture2D.whiteTexture, new Rect(0, 0, 4, 4), Vector2.one / 2);
            dark = new GameObject("Dark", typeof(RectTransform)).AddComponent<Image>();
            dark.transform.SetParent(shape, false);
            dark.sprite = white;
            dark.color = new Color(5 / 255f, 8 / 255f, 14 / 255f, 0.74f);
            dark.type = Image.Type.Filled;
            dark.fillMethod = Image.FillMethod.Radial360;
            dark.fillOrigin = (int)Image.Origin360.Top;
            dark.fillClockwise = false;
            dark.raycastTarget = false;
            masked = PredatorFxCanvas.Make("Hand", shape, kit);
            if (label != null) label.transform.SetAsLastSibling();
            front = PredatorFxCanvas.Make("Sparks", transform, kit);
        }
        var size = ((RectTransform)transform).rect.size;
        ((RectTransform)dark.transform).sizeDelta = Vector2.one * (size.x + size.y);
        masked.quads.Clear();
        front.quads.Clear();
        float left = PredatorFx.Cooldown(masked.quads, front.quads, since, total, size.x, size.y, kit.color, kit.flavor);
        masked.Show();
        front.Show();
        dark.fillAmount = left;
        dark.enabled = left > 0;
        if (label == null) return;
        label.gameObject.SetActive(left > 0);
        if (left > 0) label.text = Left < 1 ? Left.ToString("0.0", CultureInfo.InvariantCulture) : Mathf.CeilToInt(Left).ToString();
    }
}
`;

const NUMBERS = `${HEAD}using System.Collections.Generic;
using System.Globalization;
using TMPro;
using UnityEngine;

/// Numbers that jump off an enemy: numbers.ShowAt(enemy.position, 148, PredatorDamageNumbers.Kind.Crit).
[AddComponentMenu("UI/PredatorPaint Damage Numbers")]
public class PredatorDamageNumbers : MonoBehaviour
{
    public enum Kind { Hit, Crit, Heal, Miss }

    [Tooltip("Looks of hit, crit, heal, miss; change font, size and color there")] public TMP_Text[] looks = new TMP_Text[4];
    [Tooltip("Stops while the game is paused (Time.timeScale)")] public bool gameTime = true;
    [Tooltip("Numbers at the same place start this far apart")] public float spread = 26;
    public PredatorFx.Kit kit = new PredatorFx.Kit();

    class Item { public RectTransform root; public PredatorFxCanvas light; public TMP_Text text; public Kind kind; public float time, side; public Vector2 at; }
    readonly List<Item> live = new List<Item>();
    readonly Stack<Item>[] free = { new Stack<Item>(), new Stack<Item>(), new Stack<Item>(), new Stack<Item>() };
    int count;

    /// In the middle of this layer.
    public void Show(float amount, Kind kind = Kind.Hit) { Put(Text(amount, kind), kind, Vector2.zero); }
    public void Show(string text, Kind kind) { Put(text, kind, Vector2.zero); }
    /// At a place of the game world. camera = null takes the main camera.
    public void ShowAt(Vector3 world, float amount, Kind kind = Kind.Hit, Camera camera = null) { ShowAt(world, Text(amount, kind), kind, camera); }
    public void ShowAt(Vector3 world, string text, Kind kind, Camera camera = null)
    {
        if (camera == null) camera = Camera.main;
        if (camera == null) { Put(text, kind, Vector2.zero); return; }
        var p = camera.WorldToScreenPoint(world);
        if (p.z < 0) return; // behind the camera
        var canvas = GetComponentInParent<Canvas>().rootCanvas;
        RectTransformUtility.ScreenPointToLocalPointInRectangle((RectTransform)transform, p, canvas.renderMode == RenderMode.ScreenSpaceOverlay ? null : canvas.worldCamera, out Vector2 at);
        Put(text, kind, at - ((RectTransform)transform).rect.center);
    }
    /// Over a part of the UI, such as the bar of the boss.
    public void ShowAt(RectTransform part, float amount, Kind kind = Kind.Hit)
    {
        Put(Text(amount, kind), kind, (Vector2)transform.InverseTransformPoint(part.TransformPoint(part.rect.center)) - ((RectTransform)transform).rect.center);
    }

    string Text(float amount, Kind kind)
    {
        string n = Mathf.RoundToInt(Mathf.Abs(amount)).ToString("N0", CultureInfo.CurrentCulture);
        return kind == Kind.Crit ? n + "!" : kind == Kind.Heal ? "+" + n : kind == Kind.Miss && looks[3] != null ? looks[3].text : n;
    }

    void Put(string text, Kind kind, Vector2 at)
    {
        var look = looks[(int)kind];
        if (look == null || !isActiveAndEnabled) return;
        Item item;
        if (free[(int)kind].Count > 0) item = free[(int)kind].Pop();
        else
        {
            var go = new GameObject("Number", typeof(RectTransform));
            item = new Item { root = (RectTransform)go.transform, kind = kind };
            item.root.SetParent(transform, false);
            item.light = PredatorFxCanvas.Make("Light", item.root, kit);
            item.text = Instantiate(look, item.root);
            var rt = item.text.rectTransform;
            rt.anchorMin = rt.anchorMax = rt.pivot = Vector2.one / 2;
            rt.sizeDelta = look.rectTransform.rect.size;
            rt.anchoredPosition = Vector2.zero;
            item.text.gameObject.SetActive(true);
        }
        item.text.text = text;
        item.time = 0;
        item.side = count % 2 == 0 ? -1 : 1;
        item.at = at + new Vector2(kind == Kind.Crit ? 0 : item.side * spread * (0.4f + 0.6f * Random.value), kind == Kind.Crit ? 0 : spread * (Random.value - 0.5f));
        count++;
        item.root.gameObject.SetActive(true);
        item.root.SetAsLastSibling();
        live.Add(item);
        Draw(item);
    }

    void OnDisable() { while (live.Count > 0) Drop(live.Count - 1); }
    void Drop(int i)
    {
        var item = live[i];
        if (item.root != null) { item.root.gameObject.SetActive(false); free[(int)item.kind].Push(item); }
        live.RemoveAt(i);
    }

    void Update()
    {
        for (int i = live.Count - 1; i >= 0; i--)
        {
            live[i].time += gameTime ? Time.deltaTime : Time.unscaledDeltaTime;
            if (live[i].time > PredatorFx.LifeOf((int)live[i].kind)) Drop(i);
            else Draw(live[i]);
        }
    }

    void Draw(Item item)
    {
        var p = PredatorFx.Number((int)item.kind, item.time, item.side);
        item.root.anchoredPosition = item.at + new Vector2(p.dx, -p.dy);
        item.text.rectTransform.localScale = new Vector3(p.scaleX, p.scaleY, 1);
        item.text.rectTransform.localEulerAngles = new Vector3(0, 0, -p.rot);
        item.text.alpha = p.a;
        item.light.quads.Clear();
        PredatorFx.NumberLight(item.light.quads, (int)item.kind, item.time, item.text.fontSize, kit.flavor);
        item.light.Show();
    }
}
`;

const TRANSITION = `${HEAD}using System;
using System.Collections;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.UI;

/// Change of screens: Go(() => { menu.SetActive(false); game.SetActive(true); }) or Load("Level 2"). Opens by itself when its screen appears.
[AddComponentMenu("UI/PredatorPaint Transition")]
[RequireComponent(typeof(CanvasRenderer))]
public class PredatorTransition : RawImage
{
    public float seconds = 0.7f;
    public bool openWhenShown = true;
    public Shader veil;
    public Color veilColor = Color.black, edgeColor = Color.white;
    public float soft = 0.1f, clean = 0.02f;
    public bool hardEdge, onlyFade;

    Material mine;
    float cover;
    Coroutine running;

    /// 0 = open, 1 = everything covered
    public float Cover
    {
        get { return cover; }
        set
        {
            cover = Mathf.Clamp01(value);
            if (mine == null)
            {
                mine = new Material(veil) { hideFlags = HideFlags.HideAndDontSave };
                mine.SetColor("_Veil", veilColor);
                mine.SetColor("_Edge", edgeColor);
                mine.SetFloat("_Soft", soft);
                mine.SetFloat("_Clean", clean);
                mine.SetFloat("_Hard", hardEdge ? 1 : 0);
                mine.SetFloat("_Fade", onlyFade ? 1 : 0);
                material = mine;
            }
            mine.SetFloat("_Cover", cover);
            // Nobody presses a button behind the veil.
            raycastTarget = cover > 0.01f;
            transform.SetAsLastSibling();
            Fit();
        }
    }

    public void Open(Action done = null) { Run(1, 0, done); }
    public void Close(Action done = null) { Run(0, 1, done); }
    /// Covers the display, does what you want, opens again.
    public void Go(Action between) { Close(() => { if (between != null) between(); if (isActiveAndEnabled) StartCoroutine(Later()); }); }
    /// Covers the display and loads a scene. A transition there opens again.
    public void Load(string scene) { Close(() => SceneManager.LoadScene(scene)); }

    IEnumerator Later() { yield return null; Open(); }

    void Run(float from, float to, Action done)
    {
        if (!isActiveAndEnabled) { if (done != null) done(); return; }
        if (running != null) StopCoroutine(running);
        running = StartCoroutine(Play(from, to, done));
    }

    IEnumerator Play(float from, float to, Action done)
    {
        Cover = from;
        yield return null; // the first frame of a new scene takes long
        for (float t = 0; t < 1; t += Mathf.Min(Time.unscaledDeltaTime, 0.05f) / Mathf.Max(0.01f, seconds))
        {
            Cover = Mathf.Lerp(from, to, PredatorFx.Smooth(t));
            yield return null;
        }
        Cover = to;
        running = null;
        if (done != null) done();
    }

    /// The picture keeps its proportions on every display, so a circle stays round.
    void Fit()
    {
        var r = rectTransform.rect;
        if (texture == null || r.height <= 0) return;
        float mine = (float)texture.width / texture.height, now = r.width / r.height;
        float w = Mathf.Min(1, now / mine), h = Mathf.Min(1, mine / now);
        uvRect = new Rect((1 - w) / 2, (1 - h) / 2, w, h);
    }

    /// Nothing to see while you edit the screen.
    protected override void OnPopulateMesh(VertexHelper vh)
    {
        if (Application.isPlaying) base.OnPopulateMesh(vh);
        else vh.Clear();
    }

    protected override void OnEnable()
    {
        base.OnEnable();
        if (!Application.isPlaying) return;
        Cover = openWhenShown ? 1 : 0;
        if (openWhenShown) Open();
    }
    protected override void OnDisable() { running = null; base.OnDisable(); }
    protected override void OnDestroy() { if (mine != null) DestroyImmediate(mine); base.OnDestroy(); }
}
`;

export const UNITY_FX_RUNTIME = [
  { filename: 'Runtime/PredatorFx.cs', content: MATH },
  { filename: 'Runtime/PredatorFxCanvas.cs', content: CANVAS },
  { filename: 'Runtime/PredatorGlint.cs', content: GLINT },
  { filename: 'Runtime/PredatorReveal.cs', content: REVEAL },
  { filename: 'Runtime/PredatorCooldown.cs', content: COOLDOWN },
  { filename: 'Runtime/PredatorDamageNumbers.cs', content: NUMBERS },
  { filename: 'Runtime/PredatorTransition.cs', content: TRANSITION },
];

const atlasFile = (flavor: Flavor) => `Fx/ui_fx_${flavor}.png`;
const veilFile = (way: string, w: number, h: number) => (way === 'fade' ? '' : `Fx/veil_${way}_${veilSize(w, h).join('x')}.png`);
const FLAVORS: Flavor[] = ['soft', 'toon', 'tech'];

/** One effect of a layer with every number filled in, as the importer reads it */
export function fxSpec(own: UiFx, node: SceneNode, box: { width: number; height: number }, shape = '', ghost = '') {
  const fx: UiFx = own.style ? own : { ...own, style: node.skin?.style };
  const flavor = flavorOf(fx.style);
  const v = veilOf(fx);
  return {
    kind: fx.kind, way: fx.kind === 'transition' ? v.way : (fx.way ?? 'pop'), flavor: FLAVORS.indexOf(flavor), pictures: atlasFile(flavor),
    color: fx.kind === 'melt' ? (fx.color ?? '#ffdf9a') : fx.kind === 'transition' ? v.color : lightOf(fx), edge: v.edge, soft: v.soft, clean: v.aa, hard: v.hard,
    delay: fx.delay ?? 0, every: everyOf(fx), seconds: secondsOf(fx), strength: fx.strength ?? (fx.kind === 'reveal' ? 0 : 1), fromX: fx.fromX ?? 0, fromY: fx.fromY ?? 0,
    shape, ghost, map: fx.kind === 'transition' ? veilFile(v.way, box.width, box.height) : '',
  };
}

const png = (data: Uint8ClampedArray, w: number, h: number) => {
  const canvas = document.createElement('canvas');
  Object.assign(canvas, { width: w, height: h });
  canvas.getContext('2d')!.putImageData(new ImageData(data as Uint8ClampedArray<ArrayBuffer>, w, h), 0, 0);
  return canvas.toDataURL('image/png');
};

/** Shaders and pictures that the effects of these layers need; nothing without effects */
export function fxFiles(nodes: SceneNode[]) {
  const files = new Map<string, { filename: string; content?: string; base64DataUrl?: string }>();
  for (const node of nodes) for (const own of node.uiFx ?? []) {
    const fx: UiFx = own.style ? own : { ...own, style: node.skin?.style };
    files.set('light', { filename: 'Fx/PredatorUiLight.shader', content: FX_LIGHT_SHADER });
    const flavor = flavorOf(fx.style);
    if (!files.has(flavor)) { const a = fxAtlas(flavor); files.set(flavor, { filename: atlasFile(flavor), base64DataUrl: png(a.data, a.size, a.size) }); }
    if (fx.kind !== 'transition') continue;
    files.set('veil', { filename: 'Fx/PredatorUiVeil.shader', content: FX_VEIL_SHADER });
    const { way } = veilOf(fx);
    const file = veilFile(way, node.width, node.height);
    if (!file || files.has(file)) continue;
    const [w, h] = veilSize(node.width, node.height);
    const data = new Uint8ClampedArray(w * h * 4);
    veilMap(way, w, h).forEach((v, i) => { data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = v; data[i * 4 + 3] = 255; });
    files.set(file, { filename: file, base64DataUrl: png(data, w, h) });
  }
  return [...files.values()];
}
