"use client";
import React, { useRef, useMemo, useEffect, useState } from 'react';
import { Canvas, useFrame, useThree, extend } from '@react-three/fiber';
import { Float, Text, PerspectiveCamera, useTexture, shaderMaterial } from '@react-three/drei';
import * as THREE from 'three';
import { EffectComposer, Bloom, Vignette } from '@react-three/postprocessing';

// ─────────────────────────────────────────────
// SHADERS
// ─────────────────────────────────────────────

// Cloud overlay: luminance-based alpha + UV drift + scroll-driven warm tint
const CloudMaterial = shaderMaterial(
  { uTime: 0, uTexture: null, uOpacity: 1, uWarmth: 0 },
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
  uniform float uWarmth;
  varying vec2 vUv;
  void main() {
    float displacement = sin(vUv.y * 4.0 + uTime * 0.3) * 0.002;
    float displacement2 = cos(vUv.x * 3.0 + uTime * 0.2) * 0.001;
    vec4 color = texture2D(uTexture, vUv + vec2(displacement, displacement2));
    // Warm tint based on scroll position — clouds pick up golden hues
    vec3 warmColor = mix(color.rgb, color.rgb * vec3(1.2, 1.05, 0.75), uWarmth);
    float luminance = dot(warmColor, vec3(0.299, 0.587, 0.114));
    float alpha = smoothstep(0.02, 0.15, luminance) * uOpacity;
    gl_FragColor = vec4(warmColor, alpha);
  }
  `
);
extend({ CloudMaterial });

// Atmosphere gradient — full-screen quad transitioning from starfield to golden hour
const AtmosphereMaterial = shaderMaterial(
  { uScroll: 0, uTime: 0, uRevealProgress: 0 },
  `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
  `,
  `
  uniform float uScroll;
  uniform float uTime;
  uniform float uRevealProgress;
  varying vec2 vUv;
  
  vec3 nightColor = vec3(0.04, 0.02, 0.07);       // #0a0612
  vec3 deepPurple = vec3(0.16, 0.1, 0.23);         // #2a1a3a
  vec3 warmGold = vec3(0.83, 0.63, 0.22);          // #d4a037
  vec3 goldenHour = vec3(0.96, 0.84, 0.62);        // #f5d79e
  vec3 skyBlue = vec3(0.53, 0.81, 0.92);           // #87CEEB
  
  void main() {
    float y = vUv.y;
    
    vec3 col;
    if (uScroll < 0.3) {
      float t = uScroll / 0.3;
      vec3 top = mix(nightColor, deepPurple, t * 0.5);
      vec3 bot = mix(nightColor * 0.8, deepPurple * 0.7, t);
      col = mix(bot, top, y);
    } else if (uScroll < 0.6) {
      float t = (uScroll - 0.3) / 0.3;
      vec3 top = mix(deepPurple, warmGold * 0.6, t);
      vec3 bot = mix(deepPurple * 0.7, warmGold * 0.3, t);
      col = mix(bot, top, y);
    } else {
      float t = (uScroll - 0.6) / 0.4;
      vec3 top = mix(warmGold * 0.6, skyBlue * 0.7, t * 0.5);
      vec3 bot = mix(warmGold * 0.3, goldenHour, t);
      col = mix(bot, top, y);
    }
    
    // Subtle animated noise for life
    float noise = sin(vUv.x * 20.0 + uTime * 0.5) * sin(vUv.y * 15.0 + uTime * 0.3) * 0.01;
    col += noise;
    
    // During reveal, fade atmosphere to let Shoreline show through
    // Shift to warm golden tones and reduce opacity
    float revealFade = 1.0 - uRevealProgress * 0.95;
    col = mix(col, goldenHour * 0.3, uRevealProgress * 0.6);
    
    gl_FragColor = vec4(col, revealFade);
  }
  `
);
extend({ AtmosphereMaterial });

// God rays — radial light beams from a sun position below
const GodRaysMaterial = shaderMaterial(
  { uScroll: 0, uTime: 0, uIntensity: 0 },
  `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
  `,
  `
  uniform float uScroll;
  uniform float uTime;
  uniform float uIntensity;
  varying vec2 vUv;
  
  void main() {
    // Sun position — center-bottom of screen, shifts up as you scroll
    vec2 sunPos = vec2(0.5, -0.2 + uScroll * 0.5);
    vec2 delta = vUv - sunPos;
    float dist = length(delta);
    
    // Radial rays
    float angle = atan(delta.y, delta.x);
    float rays = sin(angle * 8.0 + uTime * 0.3) * 0.5 + 0.5;
    rays *= sin(angle * 13.0 - uTime * 0.2) * 0.5 + 0.5;
    
    // Falloff from sun position
    float falloff = 1.0 / (1.0 + dist * 3.0);
    falloff = pow(falloff, 1.5);
    
    // Combine
    float godRay = rays * falloff * uIntensity;
    
    // Warm golden color
    vec3 rayColor = vec3(1.0, 0.85, 0.5) * godRay;
    
    gl_FragColor = vec4(rayColor, godRay * 0.6);
  }
  `
);
extend({ GodRaysMaterial });

declare global {
  namespace JSX {
    interface IntrinsicElements {
      cloudMaterial: any;
      atmosphereMaterial: any;
      godRaysMaterial: any;
    }
  }
}

// ─────────────────────────────────────────────
// HOOKS
// ─────────────────────────────────────────────

// Fake countdown — always 9 days, live H:M:S within the day
function useCountdown() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  if (!now) return null;
  // Always 9 days. H:M:S counts down within the current day (resets at midnight)
  const midnight = new Date(now);
  midnight.setHours(24, 0, 0, 0);
  const remaining = midnight.getTime() - now.getTime();
  const hours = Math.floor((remaining / (1000 * 60 * 60)) % 24);
  const minutes = Math.floor((remaining / (1000 * 60)) % 60);
  const seconds = Math.floor((remaining / 1000) % 60);
  return { days: 9, hours, minutes, seconds };
}

// Smoothed scroll with adaptive lerp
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

  useEffect(() => {
    let raf: number;
    const tick = () => {
      const delta = targetRef.current - scrollRef.current;
      const speed = 0.06 + Math.abs(delta) * 0.2;
      scrollRef.current += delta * Math.min(speed, 0.15);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  return { smooth: scrollRef, raw: targetRef };
}

// ─────────────────────────────────────────────
// SCROLL PHASE CALCULATOR
// ─────────────────────────────────────────────

// Maps scroll 0–1 to current number, transition progress, and atmosphere state
function getScrollPhase(scroll: number) {
  // 10 sections: 9,8,7,6,5,4,3,2,1,0 — each gets ~10% of scroll
  // Last 5% is the reveal
  const sectionCount = 10;
  const revealStart = 0.92;
  
  if (scroll >= revealStart) {
    const revealProgress = (scroll - revealStart) / (1 - revealStart);
    return {
      currentNumber: 0,
      nextNumber: -1,
      transition: revealProgress,
      sectionProgress: 1,
      isRevealing: true,
      warmth: 1,
      godRayIntensity: Math.max(0, 0.8 - revealProgress * 1.2), // Fade god rays during reveal
      revealProgress,
    };
  }
  
  const adjusted = scroll / revealStart;
  const rawSection = adjusted * sectionCount;
  const sectionIndex = Math.min(Math.floor(rawSection), sectionCount - 1);
  const sectionProgress = rawSection - sectionIndex;
  const currentNumber = 9 - sectionIndex;
  const nextNumber = currentNumber > 0 ? currentNumber - 1 : 0;
  
  // Atmosphere warmth increases with descent
  const warmth = Math.pow(scroll, 1.5);
  
  // God rays start at 30% scroll, peak at 80%, then begin fading
  let godRayIntensity = 0;
  if (scroll > 0.25) {
    godRayIntensity = Math.min((scroll - 0.25) / 0.5, 1.0) * 0.7;
  }
  // Begin tapering god rays as we approach reveal
  if (scroll > 0.8) {
    godRayIntensity *= Math.max(0, 1 - (scroll - 0.8) / 0.12);
  }
  
  return {
    currentNumber,
    nextNumber,
    transition: 0,
    sectionProgress,
    isRevealing: false,
    warmth,
    godRayIntensity,
    revealProgress: 0,
  };
}

// ─────────────────────────────────────────────
// 3D COMPONENTS
// ─────────────────────────────────────────────

// Atmosphere background — full screen gradient that shifts with scroll
const AtmosphereBackground = ({ scrollRef }: { scrollRef: React.MutableRefObject<number> }) => {
  const matRef = useRef<any>(null);
  
  useFrame((state) => {
    if (matRef.current) {
      matRef.current.uScroll = scrollRef.current;
      matRef.current.uTime = state.clock.getElapsedTime();
      const phase = getScrollPhase(scrollRef.current);
      matRef.current.uRevealProgress = phase.revealProgress;
    }
  });
  
  return (
    <mesh position={[0, 0, -30]}>
      <planeGeometry args={[200, 200]} />
      <atmosphereMaterial ref={matRef} transparent={true} depthWrite={false} />
    </mesh>
  );
};

// God rays overlay
const GodRays = ({ scrollRef }: { scrollRef: React.MutableRefObject<number> }) => {
  const matRef = useRef<any>(null);
  
  useFrame((state) => {
    if (!matRef.current) return;
    const phase = getScrollPhase(scrollRef.current);
    matRef.current.uScroll = scrollRef.current;
    matRef.current.uTime = state.clock.getElapsedTime();
    matRef.current.uIntensity = phase.godRayIntensity;
  });
  
  return (
    <mesh position={[0, 0, 3]}>
      <planeGeometry args={[80, 45]} />
      <godRaysMaterial
        ref={matRef}
        transparent={true}
        blending={THREE.AdditiveBlending}
        depthWrite={false}
      />
    </mesh>
  );
};

// Cloud overlay layer with warm tinting
const CloudLayer = ({ texture, opacity, scrollFactor, z, scrollRef, driftSpeed = 0, partDirection = 1 }: { 
  texture: any, opacity: number, scrollFactor: number, z: number, 
  scrollRef: React.MutableRefObject<number>, driftSpeed?: number, partDirection?: number
}) => {
  const materialRef = useRef<any>(null);
  const meshRef = useRef<THREE.Mesh>(null);

  useFrame((state) => {
    if (materialRef.current) {
      materialRef.current.uTime = state.clock.getElapsedTime();
      const phase = getScrollPhase(scrollRef.current);
      materialRef.current.uWarmth = phase.warmth;
      
      // Clouds become more opaque mid-descent, then thin out
      const scroll = scrollRef.current;
      let dynamicOpacity = opacity;
      if (scroll < 0.4) {
        dynamicOpacity = opacity * (1 + scroll * 0.5);
      } else if (scroll > 0.75) {
        dynamicOpacity = opacity * Math.max(0.2, 1 - (scroll - 0.75) * 3);
      }
      // Fade out more aggressively during reveal
      if (phase.revealProgress > 0) {
        dynamicOpacity *= Math.max(0, 1 - phase.revealProgress * 1.8);
      }
      materialRef.current.uOpacity = dynamicOpacity;
    }
    if (meshRef.current) {
      const scrollOffset = scrollRef.current;
      const phase = getScrollPhase(scrollOffset);
      meshRef.current.position.y = -scrollOffset * scrollFactor;
      // Base drift
      let xPos = Math.sin(state.clock.getElapsedTime() * driftSpeed) * 2;
      // Cloud parting effect during reveal — slide laterally
      if (phase.revealProgress > 0) {
        const partEased = phase.revealProgress * phase.revealProgress; // ease-in
        xPos += partDirection * partEased * 35; // Slide outward
      }
      meshRef.current.position.x = xPos;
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

// All image-based layers (background + clouds + Shoreline)
const ImageLayers = ({ scrollRef }: { scrollRef: React.MutableRefObject<number> }) => {
  const cloudTextures = useTexture([
    '/bg1_ai.png',
    '/clouds_back_ai.png',
    '/clouds_mid_ai.png', 
    '/clouds_front_ai.png'
  ]);
  const shorelineTexture = useTexture('/shoreline_ai.jpg');
  const [texture1, texture2, texture3, texture4] = cloudTextures;

  useEffect(() => {
    [...cloudTextures, shorelineTexture].forEach((texture) => {
      texture.minFilter = THREE.LinearMipMapLinearFilter;
      texture.magFilter = THREE.LinearFilter;
      texture.anisotropy = 16;
      texture.generateMipmaps = true;
    });
  }, [cloudTextures, shorelineTexture]);

  return (
    <group position={[0, 0, -5]}>
      {/* Starfield background — fades out as atmosphere takes over */}
      <StarfieldLayer texture={texture1} scrollRef={scrollRef} />
      
      {/* Shoreline Amphitheatre — behind clouds, revealed as they part */}
      <ShorelineLayer texture={shorelineTexture} scrollRef={scrollRef} />
      
      {/* Cloud layers — part left/right during reveal to expose Shoreline */}
      <CloudLayer texture={texture2} opacity={0.35} scrollFactor={4} z={-10} scrollRef={scrollRef} driftSpeed={0.03} partDirection={-1} />
      <CloudLayer texture={texture3} opacity={0.45} scrollFactor={7} z={-5} scrollRef={scrollRef} driftSpeed={0.05} partDirection={1} />
      <CloudLayer texture={texture4} opacity={0.5} scrollFactor={10} z={0} scrollRef={scrollRef} driftSpeed={0.08} partDirection={-1} />
    </group>
  );
};

// Starfield background that fades out as atmosphere warms
const StarfieldLayer = ({ texture, scrollRef }: { texture: THREE.Texture, scrollRef: React.MutableRefObject<number> }) => {
  const matRef = useRef<THREE.MeshBasicMaterial>(null);
  const meshRef = useRef<THREE.Mesh>(null);
  
  useFrame(() => {
    if (matRef.current) {
      // Starfield fades out by 50% scroll
      matRef.current.opacity = Math.max(0, 1 - scrollRef.current * 2.5);
    }
    if (meshRef.current) {
      meshRef.current.position.y = -scrollRef.current * 2;
    }
  });
  
  return (
    <mesh ref={meshRef} position={[0, 0, -15]}>
      <planeGeometry args={[60, 33.75]} />
      <meshBasicMaterial ref={matRef} map={texture} transparent opacity={1} />
    </mesh>
  );
};

// Shoreline Amphitheatre — emerges from below clouds
const ShorelineLayer = ({ texture, scrollRef }: { texture: THREE.Texture, scrollRef: React.MutableRefObject<number> }) => {
  const matRef = useRef<THREE.MeshBasicMaterial>(null);
  const meshRef = useRef<THREE.Mesh>(null);
  
  useFrame(() => {
    if (!matRef.current || !meshRef.current) return;
    const scroll = scrollRef.current;
    const phase = getScrollPhase(scroll);
    
    // Camera descends from y=5 to y=-60 with cubic easing
    // We need the Shoreline to be positioned where the camera will be looking
    const t = scroll < 0.5
      ? 4 * scroll * scroll * scroll
      : 1 - Math.pow(-2 * scroll + 2, 3) / 2;
    const cameraY = 5 + ((-60) - 5) * t; // Same lerp as CameraController
    
    // Start fading in at 78%, fully visible by 93% — Shoreline is a late reveal
    const fadeStart = 0.78;
    const fadeEnd = 0.93;
    if (scroll < fadeStart) {
      matRef.current.opacity = 0;
    } else {
      matRef.current.opacity = Math.min(1, (scroll - fadeStart) / (fadeEnd - fadeStart));
    }
    
    // During reveal, push to full opacity
    if (phase.revealProgress > 0) {
      matRef.current.opacity = Math.min(1, matRef.current.opacity + phase.revealProgress * 0.3);
    }
    
    // Cinematic scale-up
    const baseScale = 0.7 + scroll * 0.3;
    const revealScale = phase.revealProgress > 0 ? 1 + phase.revealProgress * 0.15 : 1;
    const finalScale = baseScale * revealScale;
    meshRef.current.scale.set(finalScale, finalScale, 1);
    
    // Position Shoreline at camera's Y level, slightly below center
    meshRef.current.position.y = cameraY - 2;
    // Push forward in Z during reveal
    meshRef.current.position.z = -8 + phase.revealProgress * 6;
  });
  
  return (
    <mesh ref={meshRef} position={[0, -5, -8]}>
      <planeGeometry args={[55, 30.9]} />
      <meshBasicMaterial ref={matRef} map={texture} transparent opacity={0} />
    </mesh>
  );
};

// ─────────────────────────────────────────────
// Camera-following countdown display that shows one number at a time
const CountdownDisplay = ({ scrollRef }: { scrollRef: React.MutableRefObject<number> }) => {
  const groupRef = useRef<THREE.Group>(null);
  const textRef = useRef<any>(null);
  const glowRef = useRef<any>(null);
  const { camera } = useThree();
  
  // Track which number to display
  const currentNumberRef = useRef(9);
  const [displayNumber, setDisplayNumber] = useState('9');
  
  // Particle system for dissipation
  const particleCount = 120;
  const particleRef = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  
  const particleData = useMemo(() => {
    const data = [];
    const googleColors = ['#4285F4', '#EA4335', '#FBBC05', '#34A853', '#ffffff', '#d4af37'];
    for (let i = 0; i < particleCount; i++) {
      const angle = (i / particleCount) * Math.PI * 2;
      const radius = 1.5 + Math.random() * 3.5;
      data.push({
        baseX: Math.cos(angle) * radius * (0.3 + Math.random() * 0.7),
        baseY: Math.sin(angle) * radius * (0.3 + Math.random() * 0.7),
        baseZ: (Math.random() - 0.5) * 3,
        velocityX: (Math.random() - 0.5) * 20,
        velocityY: (Math.random() - 0.5) * 12 - 5,
        velocityZ: (Math.random() - 0.5) * 10,
        rotSpeed: Math.random() * 3,
        size: 0.04 + Math.random() * 0.12,
        color: new THREE.Color(googleColors[Math.floor(Math.random() * googleColors.length)]),
      });
    }
    return data;
  }, []);

  useFrame((state) => {
    if (!groupRef.current) return;
    const scroll = scrollRef.current;
    
    // Calculate current number from scroll position
    const revealStart = 0.92;
    const sectionSize = revealStart / 10;
    
    let currentNum: number;
    let sectionProgress: number;
    
    if (scroll >= revealStart) {
      currentNum = 0;
      sectionProgress = 1;
    } else {
      const sectionIndex = Math.min(Math.floor(scroll / sectionSize), 9);
      currentNum = 9 - sectionIndex;
      sectionProgress = (scroll - sectionIndex * sectionSize) / sectionSize;
    }
    
    // Update displayed number when it changes
    if (currentNum !== currentNumberRef.current) {
      currentNumberRef.current = currentNum;
      setDisplayNumber(String(currentNum));
    }
    
    // Position the group in front of the camera
    const camPos = camera.position;
    const offset = 12; // Distance in front of camera
    groupRef.current.position.set(
      camPos.x,
      camPos.y - 0.5, // Slightly below center
      camPos.z - offset
    );
    
    // Opacity: fade in → hold → dissolve
    const fadeInEnd = 0.12;
    const dissolveStart = 0.65;
    
    let numberOpacity: number;
    let dissolveProgress: number;
    
    // Number 9 starts fully visible
    if (currentNum === 9 && sectionProgress < dissolveStart) {
      numberOpacity = 1;
      dissolveProgress = 0;
    } else if (sectionProgress < fadeInEnd) {
      numberOpacity = sectionProgress / fadeInEnd;
      dissolveProgress = 0;
    } else if (sectionProgress < dissolveStart) {
      numberOpacity = 1;
      dissolveProgress = 0;
    } else {
      dissolveProgress = (sectionProgress - dissolveStart) / (1 - dissolveStart);
      numberOpacity = Math.max(0, 1 - dissolveProgress * 1.5);
    }
    
    // Hide numbers during reveal phase
    if (scroll >= revealStart) {
      numberOpacity = Math.max(0, 1 - ((scroll - revealStart) / (1 - revealStart)) * 3);
      dissolveProgress = 0;
    }
    
    const pulse = 1 + Math.sin(state.clock.getElapsedTime() * 0.8) * 0.015;
    const baseScale = currentNum === 9 ? 1.0 : 0.75;
    
    if (textRef.current) {
      textRef.current.fillOpacity = numberOpacity;
      textRef.current.scale.setScalar(baseScale * pulse);
      textRef.current.rotation.y = dissolveProgress * 0.5;
      textRef.current.rotation.x = dissolveProgress * 0.2;
    }
    
    if (glowRef.current) {
      glowRef.current.fillOpacity = numberOpacity * 0.35;
      glowRef.current.scale.setScalar(baseScale * pulse * 1.08);
      glowRef.current.rotation.y = dissolveProgress * 0.5;
      glowRef.current.rotation.x = dissolveProgress * 0.2;
    }
    
    // Particle dissipation
    if (particleRef.current) {
      if (dissolveProgress > 0) {
        particleData.forEach((p, i) => {
          const t = dissolveProgress;
          const eased = t * t;
          
          dummy.position.set(
            p.baseX + p.velocityX * eased,
            p.baseY + p.velocityY * eased,
            p.baseZ + p.velocityZ * eased
          );
          
          const particleScale = p.size * (1 - t * 0.7);
          dummy.scale.setScalar(Math.max(0.01, particleScale));
          dummy.rotation.set(t * p.rotSpeed * 3, t * p.rotSpeed * 2, t * p.rotSpeed);
          dummy.updateMatrix();
          particleRef.current!.setMatrixAt(i, dummy.matrix);
          particleRef.current!.setColorAt(i, p.color);
        });
        particleRef.current.instanceMatrix.needsUpdate = true;
        if (particleRef.current.instanceColor) particleRef.current.instanceColor.needsUpdate = true;
        
        if (particleRef.current.material instanceof THREE.Material) {
          particleRef.current.material.opacity = Math.max(0, 1 - dissolveProgress * 1.2);
        }
      } else {
        // Hide particles
        particleData.forEach((_, i) => {
          dummy.position.set(0, -10000, 0);
          dummy.scale.setScalar(0.001);
          dummy.updateMatrix();
          particleRef.current!.setMatrixAt(i, dummy.matrix);
        });
        particleRef.current.instanceMatrix.needsUpdate = true;
      }
    }
  });

  const fontSize = displayNumber === '9' ? 9 : 7;

  return (
    <group ref={groupRef}>
      {/* Glow layer */}
      <Text
        ref={glowRef}
        fontSize={fontSize}
        color="#d4af37"
        position={[0, 0, -0.2]}
        maxWidth={10}
        textAlign="center"
        fillOpacity={0}
        letterSpacing={-0.05}
        font="/fonts/PlayfairDisplay-Bold.ttf"
      >
        {displayNumber}
      </Text>
      {/* Main number */}
      <Text
        ref={textRef}
        fontSize={fontSize}
        color="#ffffff"
        position={[0, 0, 0]}
        maxWidth={10}
        textAlign="center"
        fillOpacity={0}
        letterSpacing={-0.05}
        font="/fonts/PlayfairDisplay-Bold.ttf"
      >
        {displayNumber}
      </Text>
      {/* Dissipation particles */}
      <instancedMesh ref={particleRef} args={[undefined, undefined, particleCount]}>
        <sphereGeometry args={[0.08, 6, 6]} />
        <meshBasicMaterial
          transparent
          opacity={0}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </instancedMesh>
    </group>
  );
};

// ─────────────────────────────────────────────
// AMBIENT CLOUD PARTICLES — denser as you descend
// ─────────────────────────────────────────────

const AmbientParticles = ({ count = 300, scrollRef }: { count?: number, scrollRef: React.MutableRefObject<number> }) => {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const { viewport, mouse } = useThree();

  const googleColors = useMemo(() => ['#4285F4', '#EA4335', '#FBBC05', '#34A853'], []);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  
  const particles = useMemo(() => {
    const temp = [];
    for (let i = 0; i < count; i++) {
      const t = Math.random() * 100;
      const factor = 20 + Math.random() * 100;
      const speed = 0.005 + Math.random() / 400;
      const xFactor = -25 + Math.random() * 50;
      const yFactor = -60 + Math.random() * 120; // Spread across full descent
      const zFactor = -15 + Math.random() * 30;
      const color = new THREE.Color(googleColors[Math.floor(Math.random() * googleColors.length)]);
      // Some particles are warm-tinted in lower regions
      if (yFactor < -20) {
        color.lerp(new THREE.Color('#d4af37'), 0.3 + Math.random() * 0.3);
      }
      temp.push({ t, factor, speed, xFactor, yFactor, zFactor, mx: 0, my: 0, color });
    }
    return temp;
  }, [count, googleColors]);

  useFrame((state) => {
    if (!mesh.current) return;
    const scroll = scrollRef.current;
    const time = state.clock.getElapsedTime();
    
    particles.forEach((particle, i) => {
      let { t, factor, speed, xFactor, yFactor, zFactor } = particle;
      t = particle.t += speed / 2;
      const s = Math.cos(t);
      
      // Mouse repulsion
      const mouseX3D = (mouse.x * viewport.width) / 2;
      const mouseY3D = (mouse.y * viewport.height) / 2;
      const dx = dummy.position.x - mouseX3D;
      const dy = dummy.position.y - mouseY3D;
      const dist = Math.sqrt(dx * dx + dy * dy);
      
      let repelX = 0, repelY = 0;
      if (dist < 6) {
        repelX = (dx / dist) * (6 - dist) * 0.2;
        repelY = (dy / dist) * (6 - dist) * 0.2;
      }
      particle.mx += (repelX - particle.mx) * 0.04;
      particle.my += (repelY - particle.my) * 0.04;

      dummy.position.set(
        (xFactor + Math.cos((t / 10) * factor) + (Math.sin(t) * factor) / 10) + particle.mx * 8,
        (yFactor + Math.sin((t / 10) * factor) + (Math.cos(t * 2) * factor) / 10) + particle.my * 8,
        (zFactor + Math.cos((t / 10) * factor) + (Math.sin(t * 3) * factor) / 10)
      );
      
      const scale = Math.max(0.2, s * 1.5 + 0.8);
      dummy.scale.set(scale, scale, scale);
      dummy.updateMatrix();
      mesh.current!.setMatrixAt(i, dummy.matrix);
      mesh.current!.setColorAt(i, particle.color);
    });
    mesh.current.instanceMatrix.needsUpdate = true;
    if (mesh.current.instanceColor) mesh.current.instanceColor.needsUpdate = true;
  });

  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, count]} position={[0, 0, -3]}>
      <sphereGeometry args={[0.04, 6, 6]} />
      <meshBasicMaterial
        transparent
        opacity={0.5}
        blending={THREE.AdditiveBlending}
        depthWrite={false}
      />
    </instancedMesh>
  );
};

// ─────────────────────────────────────────────
// CAMERA — descent arc through the clouds
// ─────────────────────────────────────────────

const CameraController = ({ scrollRef }: { scrollRef: React.MutableRefObject<number> }) => {
  const cameraRef = useRef<any>(null);
  
  useFrame((state) => {
    if (!cameraRef.current) return;
    const scroll = scrollRef.current;
    
    // Cubic ease-in-out
    const t = scroll < 0.5
      ? 4 * scroll * scroll * scroll
      : 1 - Math.pow(-2 * scroll + 2, 3) / 2;
    
    // Descent path: high in sky → through clouds → looking down at ground
    const z = THREE.MathUtils.lerp(18, 4, t);
    const y = THREE.MathUtils.lerp(5, -60, t); // Much longer vertical descent
    
    // Camera tilt: slightly up at start, level mid, looking down at end
    const rotX = THREE.MathUtils.lerp(0.05, -0.15, t);
    
    // Subtle roll for organic feel
    const roll = Math.sin(scroll * Math.PI * 2) * 0.02;
    
    cameraRef.current.position.set(0, y, z);
    cameraRef.current.rotation.set(rotX, 0, roll);
  });
  
  return <PerspectiveCamera ref={cameraRef} makeDefault position={[0, 5, 18]} fov={55} />;
};

// ─────────────────────────────────────────────
// HTML OVERLAY COMPONENTS
// ─────────────────────────────────────────────

const CountdownUnit = ({ value, label }: { value: number, label: string }) => (
  <div className="countdown-unit">
    <div className="countdown-value">{String(value).padStart(2, '0')}</div>
    <div className="countdown-label">{label}</div>
  </div>
);

// ─────────────────────────────────────────────
// MAIN EXPORT
// ─────────────────────────────────────────────

export default function Cloud9Experience() {
  const [mounted, setMounted] = useState(false);
  const { smooth: scrollRef } = useWindowScroll();
  const countdown = useCountdown();
  
  const [htmlScroll, setHtmlScroll] = useState(0);
  const [revealTriggered, setRevealTriggered] = useState(false);

  useEffect(() => { setMounted(true); }, []);

  useEffect(() => {
    let raf: number;
    const sync = () => {
      const s = scrollRef.current;
      setHtmlScroll(s);
      if (s > 0.88 && !revealTriggered) setRevealTriggered(true);
      raf = requestAnimationFrame(sync);
    };
    raf = requestAnimationFrame(sync);
    return () => cancelAnimationFrame(raf);
  }, [scrollRef, revealTriggered]);

  if (!mounted) return <div className="h-screen w-full bg-black" />;

  const revealOpacity = htmlScroll > 0.9 ? Math.min((htmlScroll - 0.9) * 10, 1) : 0;
  
  // Current number for the HTML display
  const phase = getScrollPhase(htmlScroll);

  return (
    <main className="min-h-[1100vh] w-full bg-black font-sans text-white relative">
      {/* ── WebGL Canvas ── */}
      <div className="fixed inset-0 z-0 pointer-events-none">
        <Canvas shadows className="pointer-events-auto" gl={{ alpha: false }} style={{ background: 'black' }}>
          <CameraController scrollRef={scrollRef} />
          <ambientLight intensity={0.3} />
          <pointLight position={[10, 10, 10]} intensity={1.5} color="#d4af37" />
          {/* Directional light that warms up during descent */}
          <directionalLight 
            position={[0, -20, 5]} 
            intensity={0.5}
            color="#f5d79e"
          />
          
          {/* Atmosphere background */}
          <AtmosphereBackground scrollRef={scrollRef} />
          
          <React.Suspense fallback={null}>
            <ImageLayers scrollRef={scrollRef} />
          </React.Suspense>
          
          {/* God rays */}
          <GodRays scrollRef={scrollRef} />
          
          {/* Ambient cloud particles */}
          <AmbientParticles scrollRef={scrollRef} />
          
          {/* Countdown numbers 9→0 */}
          <CountdownDisplay scrollRef={scrollRef} />
          
          <EffectComposer>
            <Bloom luminanceThreshold={0.15} luminanceSmoothing={0.9} height={300} intensity={1.2} />
            <Vignette eskil={false} offset={0.1} darkness={1.1} />
          </EffectComposer>
        </Canvas>
      </div>

      {/* ── HTML Overlay ── */}
      <div className="relative z-10 w-full h-full pointer-events-none flex flex-col">
        {/* Top prompt — fades out quickly */}
        <section className="h-screen flex flex-col items-center justify-center p-6">
          <div style={{ opacity: Math.max(0, 1 - htmlScroll * 8) }}>
            <h2 className="text-white text-xl md:text-2xl font-light tracking-[0.5em] uppercase mb-4 drop-shadow-[0_0_15px_rgba(212,175,55,0.8)] opacity-80 pointer-events-auto text-center">
              Scroll to Descend
            </h2>
            <p className="text-white/30 text-sm tracking-[0.3em] uppercase text-center">
              Cloud Nine → I/O 2026
            </p>
          </div>
        </section>
        
        {/* Spacer sections for scroll — these are invisible, the 3D scene is the content */}
        {Array.from({ length: 9 }, (_, i) => (
          <section key={i} className="h-screen" />
        ))}
        
        {/* ── Final Reveal ── */}
        <section className="h-screen flex flex-col items-center justify-center p-6 pb-24">
          <div
            style={{ 
              opacity: revealOpacity, 
              transform: `translateY(${revealOpacity > 0 ? 0 : 40}px) scale(${0.95 + revealOpacity * 0.05})`,
              transition: 'opacity 0.6s ease, transform 0.8s cubic-bezier(0.16,1,0.3,1)' 
            }}
            className="pointer-events-auto w-full max-w-3xl"
          >
            {revealTriggered && (
              <div className="reveal-border">
                <div className="reveal-inner px-6 py-8 md:px-12 md:py-12 flex flex-col items-center">
                  
                  {/* Venue */}
                  <div className="reveal-row text-center">
                    <span className="text-[#d4af37] tracking-[0.5em] text-xs md:text-sm font-medium uppercase">
                      Shoreline Amphitheatre &nbsp;·&nbsp; Mountain View, CA
                    </span>
                  </div>

                  {/* Title */}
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

                  {/* Divider */}
                  <div className="reveal-row w-full max-w-md">
                    <hr className="glow-divider" />
                  </div>

                  {/* Live countdown ticker — always 9 days */}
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

                  {/* Tagline */}
                  <div className="reveal-row mt-6 md:mt-8 text-center">
                    <p className="text-white/40 text-xs tracking-[0.4em] uppercase font-light">
                      On Cloud Nine &nbsp;·&nbsp; May 19–20, 2026
                    </p>
                  </div>
                  
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}
