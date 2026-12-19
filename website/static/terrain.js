// A cross-section of a folded surface. Every ridge is drawn at display resolution.
(() => {
  const canvas = document.getElementById("terrain");
  const ctx = canvas.getContext("2d");
  const bell = x => Math.exp(-x*x);

  function paint() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const scale = Math.min(devicePixelRatio || 1, 3);
    canvas.width = w * scale;
    canvas.height = h * scale;
    ctx.scale(scale, scale);
    const scaleH = h / 190;
    const glow = ctx.createRadialGradient(w*.62,h*.53,0,w*.62,h*.53,w*.39);
    glow.addColorStop(0, "rgba(232,83,22,0.095)");
    glow.addColorStop(1, "rgba(232,83,22,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0,0,w,h);
    ctx.fillStyle = "rgba(227,196,161,0.22)";
    for (let x = 0; x < w; x += 19 * scaleH)
      for (let y = h/2 % (19*scaleH); y < h; y += 19 * scaleH)
        ctx.fillRect(x,y,1.15*scaleH,1.15*scaleH);

    // Move the crests sideways with depth, so the contour lines fold over each other.
    const height = (x, d) => (0.76 + 0.38*d
        - (0.24 + d*.09)*bell((x - .29 - .18*d)/.125)
        - (0.69 - .24*d)*bell((x - .62 + .16*d)/(.098 + .049*d))
        - (0.24 + .26*d)*bell((x - .92 - .16*d)/.14)
        - (0.08 + d*.21)*bell((x - .74 - .09*d)/.084)
        + .055*Math.sin(12*x+5*d) + .016*Math.cos(24*x+4*d)
    )*h;
    const line = ctx.createLinearGradient(0,0,w,0);
    line.addColorStop(0, "#c45421");
    line.addColorStop(.34, "#e35f27");
    line.addColorStop(.6, "#ff9a50");
    line.addColorStop(.73, "#fa692d");
    line.addColorStop(1, "#c94d1a");
    ctx.lineWidth = .95 * scaleH;
    for (let i=0; i<=60; i++) {
      const depth = i/60;
      ctx.beginPath();
      for (let px=0; px<=w+3; px+=2) ctx.lineTo(px, height(px/w,depth));
      ctx.strokeStyle = line;
      ctx.globalAlpha = (.7 + .16*Math.cos(depth*10)) * (1-depth*.6);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  new ResizeObserver(paint).observe(canvas);
})();
