'use client';

import { useEffect, useRef, useState } from 'react';

function nameToGuessedDomain(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '') + '.com';
}

interface RestaurantLogoProps {
  name: string;
  emoji?: string;
  size?: 'sm' | 'lg';
}

export default function RestaurantLogo({ name, emoji, size = 'sm' }: RestaurantLogoProps) {
  const [failed, setFailed] = useState(false);
  const domain = nameToGuessedDomain(name);
  const sizeClass = size === 'lg' ? 'w-12 h-12' : 'w-8 h-8';
  const textClass = size === 'lg' ? 'text-4xl' : 'text-2xl';
  const fallback = emoji ?? '🍽️';

  const loadedRef = useRef(false);
  useEffect(() => {
    if (failed) return;
    const timer = setTimeout(() => {
      if (!loadedRef.current) setFailed(true);
    }, 4000);
    return () => clearTimeout(timer);
  }, [failed]);

  if (failed) {
    return <span className={`${sizeClass} flex items-center justify-center ${textClass}`}>{fallback}</span>;
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`https://logo.clearbit.com/${domain}`}
      alt={name}
      onLoad={() => { loadedRef.current = true; }}
      onError={() => setFailed(true)}
      className={`${sizeClass} rounded object-contain`}
    />
  );
}
