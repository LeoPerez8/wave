package expo.modules.waveglass

import android.annotation.TargetApi
import android.graphics.Canvas
import android.graphics.RenderEffect
import android.graphics.RenderNode
import android.graphics.RuntimeShader

/** Both display lists are inputs to one pixel shader. They stay on the render
 * thread, including when album art finishes loading during a gesture. */
@TargetApi(33)
internal class LiquidShader {
  private val shader = RuntimeShader(SOURCE)
  private val atlas = RenderNode("Liquid pages")

  private var lastProgress = Float.NaN
  private var lastVelocity = Float.NaN
  private var lastFocus = Float.NaN
  private var lastReverse = false
  private var lastVertical = false
  private var lastOutline = false
  private var left: RenderNode? = null
  private var right: RenderNode? = null

  fun draw(canvas: Canvas, a: RenderNode, b: RenderNode, progress: Float,
           direction: String, focus: Float, velocity: Float, keepOutline: Boolean) {
    val width = a.width
    val height = a.height
    // Display lists reference the live child nodes, including late artwork.
    // Only rebuild the two draw commands when their layout or identity changes.
    val rebuild = left !== a || right !== b || atlas.width != width * 2 ||
      atlas.height != height || !atlas.hasDisplayList()
    if (rebuild) {
      atlas.setPosition(0, 0, width * 2, height)
      val input = atlas.beginRecording()
      try {
        input.drawRenderNode(a)
        input.translate(width.toFloat(), 0f)
        input.drawRenderNode(b)
      } finally {
        atlas.endRecording()
      }
      shader.setFloatUniform("size", width.toFloat(), height.toFloat())
      left = a
      right = b
    }
    val reverse = direction == "right" || direction == "down"
    val vertical = direction == "up" || direction == "down"
    val moved = progress != lastProgress || velocity != lastVelocity ||
      focus != lastFocus || reverse != lastReverse || keepOutline != lastOutline
    if (rebuild || moved) {
      shader.setFloatUniform("motion", progress, velocity, focus, if (reverse) -1f else 1f)
      lastProgress = progress
      lastVelocity = velocity
      lastFocus = focus
      lastReverse = reverse
      shader.setFloatUniform("outline", if (keepOutline) 1f else 0f)
      lastOutline = keepOutline
    }
    if (rebuild || vertical != lastVertical || moved) {
      if (rebuild || vertical != lastVertical) {
        shader.setFloatUniform("vertical", if (vertical) 1f else 0f)
        lastVertical = vertical
      }
      atlas.setRenderEffect(RenderEffect.createRuntimeShaderEffect(shader, "content"))
    }
    canvas.drawRenderNode(atlas)
  }

  fun release() {
    left = null
    right = null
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
uniform float outline;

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
  // Outside the lens the widest Gaussian is below 0.00001.
  if (abs(x) > 0.55) return samplePage(step(0.0,d),coord);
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
  half4 bent = half4(min(color,float3(sampleColor.a)), sampleColor.a);
  if (outline < 0.5) return bent;
  // The lens would drag a rounded corner's empty pixels into the cover: keep
  // the still cover's outline and let it show through where the bent one is empty.
  half4 still = samplePage(step(0.0,d),coord);
  return bent * still.a + still * (1.0 - bent.a);
}
"""
