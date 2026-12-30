import { useEffect, useRef } from 'react';
import type { AmbientParticlePreset } from '../../types/models';

interface AmbientParticlesProps {
  preset: AmbientParticlePreset;
  active: boolean;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  phase: number;
}

export function AmbientParticles({ preset, active }: AmbientParticlesProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !active || preset === 'none') return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let width = window.innerWidth;
    let height = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const count =
      preset === 'rain' ? 72 : preset === 'stars' ? 56 : preset === 'snow' ? 48 : preset === 'sakura' ? 28 : 30;

    const particles: Particle[] = Array.from({ length: count }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: preset === 'rain' ? -1.4 : preset === 'sakura' ? -0.45 + Math.random() * 0.9 : (Math.random() - 0.5) * 0.35,
      vy:
        preset === 'rain'
          ? 7 + Math.random() * 5
          : preset === 'stars'
            ? 0
            : preset === 'sunmotes'
              ? -0.25 + Math.random() * 0.45
              : 0.55 + Math.random() * 0.9,
      size:
        preset === 'rain'
          ? 12 + Math.random() * 14
          : preset === 'sakura'
            ? 4 + Math.random() * 4.5
            : preset === 'snow'
              ? 1.5 + Math.random() * 2.8
              : 1.1 + Math.random() * 2.4,
      alpha: 0.25 + Math.random() * 0.55,
      phase: Math.random() * Math.PI * 2,
    }));

    let time = 0;
    const render = () => {
      time += 0.016;
      ctx.clearRect(0, 0, width, height);

      for (const p of particles) {
        if (preset === 'rain') {
          p.x += p.vx;
          p.y += p.vy;
          if (p.y > height + 20) {
            p.y = -20;
            p.x = Math.random() * width;
          }
          if (p.x < -10) p.x = width + 10;
          ctx.strokeStyle = `rgba(186, 230, 253, ${p.alpha * 0.48})`;
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x + p.vx * 1.8, p.y + p.size);
          ctx.stroke();
        } else if (preset === 'stars') {
          const twinkle = 0.4 + 0.6 * Math.abs(Math.sin(time * 0.9 + p.phase));
          ctx.fillStyle = `rgba(224, 231, 255, ${p.alpha * twinkle})`;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * 0.65, 0, Math.PI * 2);
          ctx.fill();
        } else if (preset === 'sakura') {
          p.x += p.vx + Math.sin(time + p.phase) * 0.45;
          p.y += p.vy;
          if (p.y > height + 16) {
            p.y = -16;
            p.x = Math.random() * width;
          }
          if (p.x < -16) p.x = width + 16;
          if (p.x > width + 16) p.x = -16;
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(time * 0.9 + p.phase);
          ctx.fillStyle = `rgba(253, 164, 175, ${p.alpha * 0.72})`;
          ctx.beginPath();
          ctx.ellipse(0, 0, p.size, p.size * 0.56, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        } else if (preset === 'snow') {
          p.x += p.vx + Math.sin(time * 0.8 + p.phase) * 0.3;
          p.y += p.vy;
          if (p.y > height + 12) {
            p.y = -12;
            p.x = Math.random() * width;
          }
          ctx.fillStyle = `rgba(241, 245, 249, ${p.alpha * 0.75})`;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
        } else {
          p.x += p.vx + Math.sin(time * 0.5 + p.phase) * 0.25;
          p.y += p.vy + Math.cos(time * 0.4 + p.phase) * 0.16;
          if (p.y < -12) p.y = height + 12;
          if (p.y > height + 12) p.y = -12;
          if (p.x < -12) p.x = width + 12;
          if (p.x > width + 12) p.x = -12;
          const pulse = 0.55 + 0.45 * Math.sin(time * 1.1 + p.phase);
          ctx.fillStyle = `rgba(254, 243, 199, ${p.alpha * 0.6 * pulse})`;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      rafId = window.requestAnimationFrame(render);
    };

    window.addEventListener('resize', resize);
    rafId = window.requestAnimationFrame(render);
    return () => {
      window.removeEventListener('resize', resize);
      window.cancelAnimationFrame(rafId);
    };
  }, [active, preset]);

  if (!active || preset === 'none') return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full"
    />
  );
}
