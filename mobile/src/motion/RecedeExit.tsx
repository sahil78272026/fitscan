import React, { useEffect, useRef, useState } from 'react';
import { LayoutChangeEvent, View, ViewStyle } from 'react-native';
import { spring, clamp01 } from './spring';

export interface RecedeFrame {
  scale: number;
  opacity: number;
  translateY: number;
  collapseRatio: number;
}

/**
 * Pure deterministic recede-and-collapse frame as a function of t.
 * Pulls the item backwards (scale 1 -> 0.90, opacity 1 -> 0) and collapses space.
 */
export function computeRecedeFrame(t: number): RecedeFrame {
  const safeT = Math.max(0, t);
  return {
    scale: spring(safeT, 'settle', 1, 0.90),
    opacity: clamp01(spring(safeT, 'soft', 1, 0)),
    translateY: spring(safeT, 'settle', 0, -6),
    collapseRatio: clamp01(spring(Math.max(0, safeT - 0.08), 'settle', 1, 0)),
  };
}

interface RecedeExitProps {
  exiting: boolean;
  onExited?: () => void;
  style?: ViewStyle | ViewStyle[];
  children: React.ReactNode;
}

const EXIT_DURATION = 0.38;

export function RecedeExit({ exiting, onExited, style, children }: RecedeExitProps) {
  const [t, setT] = useState(0);
  const [measuredHeight, setMeasuredHeight] = useState<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const calledExitRef = useRef(false);

  useEffect(() => {
    if (!exiting) {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      calledExitRef.current = false;
      setT(0);
      return;
    }

    const dt = 1 / 60;
    let current = 0;

    timerRef.current = setInterval(() => {
      current = Math.min(EXIT_DURATION, current + dt);
      setT(current);
      if (current >= EXIT_DURATION) {
        if (timerRef.current) {
          clearInterval(timerRef.current);
          timerRef.current = null;
        }
        if (!calledExitRef.current && onExited) {
          calledExitRef.current = true;
          onExited();
        }
      }
    }, 1000 / 60);

    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [exiting, onExited]);

  const handleLayout = (e: LayoutChangeEvent) => {
    if (!exiting) {
      const h = e.nativeEvent.layout.height;
      if (h > 0 && h !== measuredHeight) {
        setMeasuredHeight(h);
      }
    }
  };

  if (!exiting) {
    return (
      <View onLayout={handleLayout} style={style}>
        {children}
      </View>
    );
  }

  const frame = computeRecedeFrame(t);
  const collapseStyle: ViewStyle =
    measuredHeight !== null
      ? {
          maxHeight: Math.max(0, measuredHeight * frame.collapseRatio),
          overflow: 'hidden',
        }
      : { overflow: 'hidden' };

  return (
    <View
      style={[
        style,
        collapseStyle,
        {
          opacity: frame.opacity,
          transform: [
            { scale: frame.scale },
            { translateY: frame.translateY },
          ],
        },
      ]}
      pointerEvents="none"
    >
      {children}
    </View>
  );
}
