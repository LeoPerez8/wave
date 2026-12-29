package expo.modules.waveglass

import android.annotation.TargetApi
import android.graphics.Canvas
import android.graphics.RenderEffect
import android.graphics.RenderNode
import android.graphics.RuntimeShader
import kotlin.math.roundToInt

/** Both display lists are inputs to one pixel shader. They stay on the render
 * thread, including when album art finishes loading during a gesture. */
@TargetApi(33)
internal class LiquidShader {
  private val shader = RuntimeShader(SOURCE)
  private val atlas = RenderNode("Liquid pages")

  fun draw(canvas: Canvas, a: RenderNode, b: RenderNode, progress: Float,
           direction: String, focus: Float, velocity: Float, insetPager: Boolean) {
    // Bound the two-page offscreen texture for tall posters only. The resting
    // rail and the share capture both draw the original views at full resolution.
    if (a.width <= 0 || a.height <= 0) return
    val width = if (insetPager) liquidRasterWidth(a.width, a.height) else a.width
    val height = (a.height * (width.toFloat() / a.width)).roundToInt().coerceAtLeast(1)
    val sx = width.toFloat() / a.width
    val sy = height.toFloat() / a.height
    atlas.setPosition(0, 0, width * 2, height)
    val input = atlas.beginRecording()
    try {
      input.scale(sx, sy)
      input.drawRenderNode(a)
      input.translate(a.width.toFloat(), 0f)
      input.drawRenderNode(b)
    } finally {
      atlas.endRecording()
    }
    val reverse = direction == "right" || direction == "down"
    val vertical = direction == "up" || direction == "down"
    shader.setFloatUniform("size", width.toFloat(), height.toFloat())
    shader.setFloatUniform("motion", progress, velocity, focus, if (reverse) -1f else 1f)
    shader.setFloatUniform("vertical", if (vertical) 1f else 0f)
    atlas.setRenderEffect(RenderEffect.createRuntimeShaderEffect(shader, "content"))
    canvas.save()
    canvas.scale(1f / sx, 1f / sy)
    canvas.drawRenderNode(atlas)
    canvas.restore()
  }

  fun release() {
    if (atlas.hasDisplayList()) {
      atlas.discardDisplayList()
      atlas.setRenderEffect(null)
    }
  }
}

// Port of the approved Wave Canvas adaptation of React Bits Liquid Drag.
// https://reactbits.dev/components/liquid-drag
private const val SOURCE = """
uniform shader content;
uniform float2 size;
uniform float4 motion;
uniform float vertical;

float bell(float x) { return exp(-x*x); }

half4 samplePage(float page, float2 p) {
  if (motion.w < 0.0) p.x = 1.0 - p.x;
  if (vertical > 0.5) p = p.yx;
  float2 pixel = clamp(p * size, float2(0.5), size - 0.5);
  return content.eval(pixel + float2(page * size.x, 0.0));
}

half4 layer(float page, float2 p, float split) {
  half4 green = samplePage(page,p);
  if (split < 0.00001) return green;
  half4 red = samplePage(page,p - float2(split,0.0));
  half4 blue = samplePage(page,p + float2(split,0.0));
  return half4(red.r,green.g,blue.b,max(green.a,max(red.a,blue.a)));
}

half4 main(float2 pixel) {
  if (pixel.x >= size.x) return half4(0.0);
  float2 coord = pixel / size;
  if (vertical > 0.5) coord = coord.yx;
  if (motion.w < 0.0) coord.x = 1.0 - coord.x;
  float progress = motion.x;
  float velocity = motion.y;
  float pointerY = motion.z;
  float3 effects = float3(1.0,0.74,1.0);

  float amount = smoothstep(0.0, 0.18, min(progress, 1.0 - progress));
  float speed = clamp(velocity, -3.0, 3.0);
  float y = coord.y - pointerY;
  float bow = bell(y * 3.45);
  float curl = cos(coord.y * 6.28 - 0.45) * 0.017;
  float edge = 1.125 - 1.25 * progress + amount * (curl + 0.035 * speed - 0.185 * (2.0 / (1.0 + exp(-1.24 * speed)) - 1.0) * bow);
  float d = coord.x - edge;
  float w = 1.0 + 0.08 * sin(coord.y * 5.4 - progress * 4.0) - 0.16 * bow;
  float x = d / w;
  float lens = bell(x * (14.0 + 2.0 * bow));
  float band = bell(x * 6.2);
  float2 p = coord;
  p.x += (x * 1.22 * lens - 0.004 * sin(x * 48.0) * band + 0.012 * speed * band) * amount * effects.x;
  p.y += (y * 0.023 * lens + 0.013 * sin(coord.y * 7.5 + x * 21.0) * band) * amount * effects.x;
  float split = (0.006 * lens + 0.0018 * band) * effects.y * amount;
  float mixEdge = smoothstep(-0.014, 0.014, d);

  half4 sampleColor;
  if (mixEdge <= 0.0) sampleColor = layer(0.0,p,split);
  else if (mixEdge >= 1.0) sampleColor = layer(1.0,p,split);
  else sampleColor = mix(layer(0.0,p,split),layer(1.0,p,split),half(mixEdge));
  float3 color = sampleColor.rgb;
  float ridge = x + 0.023 * cos(coord.y * 6.28) + 0.008 + 0.008 * sin(coord.y * 14.0);
  float glint = smoothstep(-1.25, 1.25, speed);
  float gleam = 0.19 * bell(ridge * 63.0) + 0.095 * bell(ridge * 34.0);
  gleam += mix(0.23, 0.035, glint) * bell((ridge + 0.083) * 90.0);
  gleam += mix(0.052, 0.223, glint) * bell((ridge - 0.134) * 92.0);
  gleam += 0.075 * bell((ridge - 0.207) * 52.0) + 0.061 * bell((ridge + 0.174) * 44.0);
  color += sampleColor.a * amount * effects.z * (gleam * (1.0 - color * 0.62) + 0.13 * band * (0.53 - color));
  return half4(min(color,float3(sampleColor.a)), sampleColor.a);
}
"""
