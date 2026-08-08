"use client";
import React, { useRef, useMemo, useEffect, useState, useCallback } from 'react';
import { Canvas, useFrame, useThree, useLoader } from '@react-three/fiber';
import { Float, Text, PerspectiveCamera, Html, Loader, useTexture, shaderMaterial } from '@react-three/drei';
import * as THREE from 'three';
import { extend } from '@react-three/fiber';
import { EffectComposer, Bloom, Vignette } from '@react-three/postprocessing';

// Cloud overlay shader — Screen blend: black = invisible, bright = visible
// Subtle UV displacement for atmospheric drift (toned down from original)
const CloudMaterial = shaderMaterial(
  { uTime: 0, uTexture: null, uOpacity: 1 },
  `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
  `,
  `
  uniform float uTime;
  uniform sampler2D uTexture;
  uniform float uOpacity;
  varying vec2 vUv;
  void main() {
    // Very subtle displacement — gentle atmospheric drift, not wobbly
    float displacement = sin(vUv.y * 4.0 + uTime * 0.3) * 0.002;
    float displacement2 = cos(vUv.x * 3.0 + uTime * 0.2) * 0.001;
    vec4 color = texture2D(uTexture, vUv + vec2(displacement, displacement2));
    // Use alpha based on luminance — brighter cloud pixels are more visible
    float luminance = dot(color.rgb, vec3(0.299, 0.587, 0.114));
    float alpha = smoothstep(0.02, 0.15, luminance) * uOpacity;
    gl_FragColor = vec4(color.rgb, alpha);
  }
  `
);
extend({ CloudMaterial });
declare global {
  namespace JSX {
    interface IntrinsicElements {
      cloudMaterial: any;
    }
  }
}

// Live countdown — Google I/O 2026 was May 19–20, 2026
const IO_DATE = new Date('2026-05-19T10:00:00-07:00'); // 10am PT kickoff

function useCountdown() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  if (!now) return null;
  const diff = Math.max(0, IO_DATE.getTime() - now.getTime());
  const days = Math.floor(diff / (1000 * 60 * 60 * 24));
  const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
  const minutes = Math.floor((diff / (1000 * 60)) % 60);
  const seconds = Math.floor((diff / 1000) % 60);
  return { days, hours, minutes, seconds };
}

// Smoothed scroll hook with cubic easing for organic descent feel
function useWindowScroll() {
  const scrollRef = useRef(0);
  const targetRef = useRef(0);

  useEffect(() => {
    const onScroll = () => {
      const scrollHeight = document.documentElement.scrollHeight - window.innerHeight;
      if (scrollHeight <= 0) { targetRef.current = 0; return; }
      targetRef.current = window.scrollY / scrollHeight;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Smooth interpolation with adaptive dampening — slower at start, faster mid-scroll
  useEffect(() => {
    let raf: number;
    const tick = () => {
      const delta = targetRef.current - scrollRef.current;
      // Adaptive lerp: gentler near edges (0.05), snappier mid-range (0.12)
      const speed = 0.05 + Math.abs(delta) * 0.15;
      scrollRef.current += delta * Math.min(speed, 0.12);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  return { smooth: scrollRef, raw: targetRef };
}

// --- The Interactive Cloud Particles ---
const CloudParticles = ({ count = 200, scrollRef }: { count?: number, scrollRef: React.MutableRefObject<number> }) => {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const { viewport, mouse } = useThree();

  const colors = useMemo(() => ['#4285F4', '#EA4335', '#FBBC05', '#34A853'], []);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  
  const particles = useMemo(() => {
    const temp = [];
    for (let i = 0; i < count; i++) {
        const t = Math.random() * 100;
        const factor = 20 + Math.random() * 100;
        const speed = 0.01 + Math.random() / 200;
        const xFactor = -20 + Math.random() * 40;
        const yFactor = -20 + Math.random() * 40;
        const zFactor = -10 + Math.random() * 20;
        const color = new THREE.Color(colors[Math.floor(Math.random() * colors.length)]);
        temp.push({ t, factor, speed, xFactor, yFactor, zFactor, mx: 0, my: 0, color });
    }
    return temp;
  }, [count, colors]);

  useFrame((state) => {
    if (!mesh.current) return;
    const scrollOffset = scrollRef.current;
    
    particles.forEach((particle, i) => {
      let { t, factor, speed, xFactor, yFactor, zFactor } = particle;
      t = particle.t += speed / 2;
      const s = Math.cos(t);
      
      const dissipation = scrollOffset * 25;
      
      const mouseX3D = (mouse.x * viewport.width) / 2;
      const mouseY3D = (mouse.y * viewport.height) / 2;
      
      const dx = dummy.position.x - mouseX3D;
      const dy = dummy.position.y - mouseY3D;
      const dist = Math.sqrt(dx * dx + dy * dy);
      
      let repelX = 0;
      let repelY = 0;
      if (dist < 8) {
        repelX = (dx / dist) * (8 - dist) * 0.3;
        repelY = (dy / dist) * (8 - dist) * 0.3;
      }

      particle.mx += (repelX - particle.mx) * 0.05;
      particle.my += (repelY - particle.my) * 0.05;

      dummy.position.set(
        (xFactor + Math.cos((t / 10) * factor) + (Math.sin(t * 1) * factor) / 10) + (xFactor > 0 ? dissipation : -dissipation) + particle.mx * 10,
        (yFactor + Math.sin((t / 10) * factor) + (Math.cos(t * 2) * factor) / 10) + particle.my * 10 + scrollOffset * 10,
        (zFactor + Math.cos((t / 10) * factor) + (Math.sin(t * 3) * factor) / 10)
      );
      
      const scale = Math.max(0.3, s * 2 + 1);
      dummy.scale.set(scale, scale, scale);
      dummy.updateMatrix();
      mesh.current!.setMatrixAt(i, dummy.matrix);
      mesh.current!.setColorAt(i, particle.color);
    });
    mesh.current.instanceMatrix.needsUpdate = true;
    if (mesh.current.instanceColor) mesh.current.instanceColor.needsUpdate = true;
    
    if (mesh.current.material instanceof THREE.Material) {
       mesh.current.material.opacity = THREE.MathUtils.lerp(0.8, 0, scrollRef.current * 0.8);
    }
  });

  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, count]} position={[0,0,-5]}>
      <sphereGeometry args={[0.05, 8, 8]} />
      <meshBasicMaterial 
        transparent 
        opacity={0.6} 
        blending={THREE.AdditiveBlending}
        depthWrite={false}
      />
    </instancedMesh>
  );
};

// Cloud overlay layer — additive blending + slow horizontal drift for atmosphere
const CloudLayer = ({ texture, opacity, scrollFactor, z, scrollRef, driftSpeed = 0 }: { 
  texture: any, opacity: number, scrollFactor: number, z: number, 
  scrollRef: React.MutableRefObject<number>, driftSpeed?: number
}) => {
  const materialRef = useRef<any>(null);
  const meshRef = useRef<THREE.Mesh>(null);

  useFrame((state) => {
    if (materialRef.current) {
      materialRef.current.uTime = state.clock.getElapsedTime();
    }
    if (meshRef.current) {
      const scrollOffset = scrollRef.current;
      // Vertical parallax from scroll
      meshRef.current.position.y = -scrollOffset * scrollFactor;
      // Slow horizontal drift — each layer at its own pace
      meshRef.current.position.x = Math.sin(state.clock.getElapsedTime() * driftSpeed) * 1.5;
    }
  });

  return (
    <mesh ref={meshRef} position={[0, 0, z]}>
      <planeGeometry args={[60, 33.75]} />
      <cloudMaterial
        ref={materialRef}
        uTexture={texture}
        uOpacity={opacity}
        transparent={true}
        blending={THREE.AdditiveBlending}
        depthWrite={false}
      />
    </mesh>
  );
};

const ImageLayers = ({ scrollRef }: { scrollRef: React.MutableRefObject<number> }) => {
  const textures = useTexture([
    '/bg1_ai.png',
    '/clouds_back_ai.png',
    '/clouds_mid_ai.png', 
    '/clouds_front_ai.png'
  ]);
  const [texture1, texture2, texture3, texture4] = textures;

  useEffect(() => {
    textures.forEach((texture) => {
      texture.minFilter = THREE.LinearMipMapLinearFilter;
      texture.magFilter = THREE.LinearFilter;
      texture.anisotropy = 16;
      texture.generateMipmaps = true;
    });
  }, [textures]);

  const scrollOffset = scrollRef.current;

  return (
    <group position={[0, 0, -5]}>
      {/* bg1: Full opaque background — moves slowest (true background) */}
      <mesh position={[0, -scrollOffset * 2, -15]}>
        <planeGeometry args={[60, 33.75]} />
        <meshBasicMaterial map={texture1} />
      </mesh>
      
      {/* Cloud overlay layers — additive blended, each moves at different speed */}
      <CloudLayer texture={texture2} opacity={0.35} scrollFactor={4} z={-10} scrollRef={scrollRef} driftSpeed={0.03} />
      <CloudLayer texture={texture3} opacity={0.45} scrollFactor={7} z={-5} scrollRef={scrollRef} driftSpeed={0.05} />
      <CloudLayer texture={texture4} opacity={0.5} scrollFactor={10} z={0} scrollRef={scrollRef} driftSpeed={0.08} />
    </group>
  );
};

const VaporousNine = ({ scrollRef, daysLeft }: { scrollRef: React.MutableRefObject<number>, daysLeft: number | null }) => {
  const textRef = useRef<any>(null);
  const glowRef = useRef<any>(null);

  useFrame((state) => {
    if (!textRef.current) return;
    const scrollOffset = scrollRef.current;
    // Cubic ease-out for smoother fade
    const t = Math.min(scrollOffset / 0.25, 1);
    const opacity = 1 - (t * t * t);
    textRef.current.fillOpacity = Math.max(0, opacity);
    // Gentle scale pulse + scroll zoom
    const pulse = 1 + Math.sin(state.clock.getElapsedTime() * 0.8) * 0.02;
    const scrollScale = 0.7 + scrollOffset * 2;
    textRef.current.scale.setScalar(scrollScale * pulse);
    textRef.current.position.z = 2 + scrollOffset * 5;
    textRef.current.rotation.y = Math.sin(scrollOffset * Math.PI) * 0.3;

    // Sync glow layer
    if (glowRef.current) {
      glowRef.current.fillOpacity = Math.max(0, opacity * 0.4);
      glowRef.current.scale.setScalar(scrollScale * pulse * 1.08);
      glowRef.current.position.z = 1.9 + scrollOffset * 5;
      glowRef.current.rotation.y = textRef.current.rotation.y;
    }
  });

  const displayNumber = daysLeft !== null ? String(daysLeft) : '9';

  return (
    <Float speed={1.5} rotationIntensity={0.1} floatIntensity={0.6}>
      {/* Glow layer behind the number — slightly larger, blurred via bloom */}
      <Text
        ref={glowRef}
        fontSize={9}
        color="#d4af37"
        position={[0, 0, 1.9]}
        maxWidth={10}
        textAlign="center"
        fillOpacity={0.4}
        letterSpacing={-0.05}
        font="/fonts/PlayfairDisplay-Bold.ttf"
      >
        {displayNumber}
      </Text>
      {/* Main number */}
      <Text
        ref={textRef}
        fontSize={8}
        color="#ffffff"
        position={[0, 0, 2]}
        maxWidth={10}
        textAlign="center"
        fillOpacity={1}
        letterSpacing={-0.05}
        font="/fonts/PlayfairDisplay-Bold.ttf"
      >
        {displayNumber}
      </Text>
    </Float>
  );
};

// Camera moves forward AND downward — descent with eased motion
const CameraController = ({ scrollRef }: { scrollRef: React.MutableRefObject<number> }) => {
  const cameraRef = useRef<any>(null);
  
  useFrame(() => {
    if (cameraRef.current) {
      const scrollOffset = scrollRef.current;
      // Cubic ease-in-out for camera motion — slow start, fast middle, slow end
      const t = scrollOffset < 0.5
        ? 4 * scrollOffset * scrollOffset * scrollOffset
        : 1 - Math.pow(-2 * scrollOffset + 2, 3) / 2;
      // Forward push (z: 15 → 5) AND downward motion (y: 0 → -8)
      const z = THREE.MathUtils.lerp(15, 5, t);
      const y = THREE.MathUtils.lerp(0, -8, t);
      // Subtle tilt downward as you descend
      const rotX = THREE.MathUtils.lerp(0, 0.05, t);
      cameraRef.current.position.z = z;
      cameraRef.current.position.y = y;
      cameraRef.current.rotation.x = -rotX;
    }
  });
  
  return <PerspectiveCamera ref={cameraRef} makeDefault position={[0, 0, 15]} fov={50} />;
};

// Countdown unit component
const CountdownUnit = ({ value, label }: { value: number, label: string }) => (
  <div className="countdown-unit">
    <div className="countdown-value">{String(value).padStart(2, '0')}</div>
    <div className="countdown-label">{label}</div>
  </div>
);

export default function Cloud9Experience() {
  const [mounted, setMounted] = useState(false);
  const { smooth: scrollRef } = useWindowScroll();
  const countdown = useCountdown();

  // Read scroll for HTML elements (re-renders via RAF-synced ref)
  const [htmlScroll, setHtmlScroll] = useState(0);
  const [revealTriggered, setRevealTriggered] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    let raf: number;
    const sync = () => {
      const s = scrollRef.current;
      setHtmlScroll(s);
      if (s > 0.65 && !revealTriggered) setRevealTriggered(true);
      raf = requestAnimationFrame(sync);
    };
    raf = requestAnimationFrame(sync);
    return () => cancelAnimationFrame(raf);
  }, [scrollRef, revealTriggered]);

  if (!mounted) return <div className="h-screen w-full bg-black" />;

  const revealOpacity = htmlScroll > 0.6 ? Math.min((htmlScroll - 0.6) * 2.5, 1) : 0;

  return (
    <main className="min-h-[300vh] w-full bg-black font-sans text-white relative">
      <div className="fixed inset-0 z-0 pointer-events-none">
        <Canvas shadows className="pointer-events-auto" gl={{ alpha: false }} style={{ background: 'black' }}>
            {/* Solid background plane behind all cloud layers */}
            <mesh position={[0, 0, -25]}>
              <planeGeometry args={[200, 200]} />
              <meshBasicMaterial color="#0a0612" />
            </mesh>
            <CameraController scrollRef={scrollRef} />
            <ambientLight intensity={0.3} />
            <pointLight position={[10, 10, 10]} intensity={1.5} color="#d4af37" />
            
            <React.Suspense fallback={null}>
              <ImageLayers scrollRef={scrollRef} />
            </React.Suspense>
            <CloudParticles scrollRef={scrollRef} />
            <VaporousNine scrollRef={scrollRef} daysLeft={countdown?.days ?? null} />
            <EffectComposer>
              <Bloom luminanceThreshold={0.2} luminanceSmoothing={0.9} height={300} intensity={1.0} />
              <Vignette eskil={false} offset={0.1} darkness={1.1} />
            </EffectComposer>
        </Canvas>
      </div>

      <div className="relative z-10 w-full h-full pointer-events-none flex flex-col">
        <section className="h-screen flex flex-col items-center justify-center p-6">
          <h2 className="text-white text-xl md:text-2xl font-light tracking-[0.5em] uppercase hover:text-[#d4af37] transition-colors mb-8 drop-shadow-[0_0_15px_rgba(212,175,55,0.8)] opacity-80 pointer-events-auto">
            Scroll to Descend
          </h2>
        </section>
        
        <section className="h-screen" />
        
        {/* ---- Cinematic Countdown Reveal ---- */}
        <section className="h-screen flex flex-col items-center justify-center p-6 pb-24">
          <div
            style={{ opacity: revealOpacity, transform: `translateY(${revealOpacity > 0 ? 0 : 60}px)`, transition: 'opacity 0.4s ease, transform 0.6s cubic-bezier(0.16,1,0.3,1)' }}
            className="pointer-events-auto w-full max-w-4xl"
          >
            <div className="reveal-border">
              <div className="reveal-inner px-6 py-10 md:px-16 md:py-16 flex flex-col items-center">
                
                {revealTriggered && (
                  <>
                    {/* Row 1: Venue */}
                    <div className="reveal-row text-center">
                      <span className="text-[#d4af37] tracking-[0.5em] text-xs md:text-sm font-medium uppercase">
                        Shoreline Amphitheatre &nbsp;·&nbsp; Mountain View, CA
                      </span>
                    </div>

                    {/* Row 2: Title */}
                    <div className="reveal-row mt-6 md:mt-8 text-center">
                      <h1 className="text-5xl md:text-7xl lg:text-8xl font-bold tracking-tight leading-none">
                        <span className="text-transparent bg-clip-text" style={{ backgroundImage: 'linear-gradient(135deg, #ffffff 0%, #e8d5f5 40%, #8a2be2 100%)' }}>
                          Google I/O
                        </span>
                        <br />
                        <span className="text-transparent bg-clip-text" style={{ backgroundImage: 'linear-gradient(135deg, #d4af37 0%, #f5e6a3 50%, #d4af37 100%)' }}>
                          2026
                        </span>
                      </h1>
                    </div>

                    {/* Row 3: Divider */}
                    <div className="reveal-row w-full max-w-md">
                      <hr className="glow-divider" />
                    </div>

                    {/* Row 4: Live Countdown */}
                    <div className="reveal-row">
                      {countdown && (
                        <div className="flex items-start gap-4 md:gap-8">
                          <CountdownUnit value={countdown.days} label="Days" />
                          <span className="countdown-separator">:</span>
                          <CountdownUnit value={countdown.hours} label="Hours" />
                          <span className="countdown-separator">:</span>
                          <CountdownUnit value={countdown.minutes} label="Min" />
                          <span className="countdown-separator">:</span>
                          <CountdownUnit value={countdown.seconds} label="Sec" />
                        </div>
                      )}
                    </div>

                    {/* Row 5: CTA */}
                    <div className="reveal-row mt-8 md:mt-10 flex flex-col sm:flex-row gap-4 items-center">
                      <a
                        href="https://io.google/2026/"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-10 py-4 rounded-full text-sm font-medium tracking-[0.2em] uppercase transition-all duration-300"
                        style={{
                          background: 'linear-gradient(135deg, #d4af37, #f5e6a3, #d4af37)',
                          backgroundSize: '200% 200%',
                          animation: 'gradientShift 4s ease infinite',
                          color: '#0a0612',
                        }}
                      >
                        Register Now
                      </a>
                      <span className="text-white/30 text-xs tracking-[0.3em] uppercase">Free &amp; Open</span>
                    </div>
                  </>
                )}

              </div>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
