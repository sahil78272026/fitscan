import React, { useRef, useEffect, useState, useMemo, useCallback } from 'react';
import { StyleSheet, Text, View, ScrollView } from 'react-native';
import { colors } from '../theme/colors';
import { font } from '../theme/tokens';

const TICK_SPACING = 10;

export default function RulerScale({
  value,
  min,
  max,
  step = 1,
  unit = '',
  majorStep = 5,
  onChange,
  accessibilityLabel = 'Scale selector',
}) {
  const scrollRef = useRef(null);
  const [containerWidth, setContainerWidth] = useState(0);
  const isUserScrollingRef = useRef(false);
  const hasMountedScrollRef = useRef(false);
  const lastReportedValueRef = useRef(null);
  const settleTimerRef = useRef(null);

  const totalSteps = Math.max(1, Math.round((max - min) / step));
  const clampedValue = Math.min(max, Math.max(min, Number(value) || min));
  const currentIdx = Math.round((clampedValue - min) / step);

  // Sync scroll position ONLY on initial layout or true external value changes
  // (never during or right after user's own scroll/momentum)
  useEffect(() => {
    if (!containerWidth || !scrollRef.current || isUserScrollingRef.current) return;

    if (
      hasMountedScrollRef.current &&
      lastReportedValueRef.current !== null &&
      Math.abs(lastReportedValueRef.current - clampedValue) < step * 0.25
    ) {
      return;
    }

    hasMountedScrollRef.current = true;
    lastReportedValueRef.current = clampedValue;
    scrollRef.current.scrollTo({
      x: currentIdx * TICK_SPACING,
      animated: false,
    });
  }, [containerWidth, currentIdx, clampedValue, step]);

  useEffect(() => {
    return () => {
      if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
    };
  }, []);

  const reportFromOffset = useCallback(
    (x) => {
      const idx = Math.min(totalSteps, Math.max(0, Math.round(x / TICK_SPACING)));
      const nextVal = Number((min + idx * step).toFixed(2));
      if (lastReportedValueRef.current !== nextVal) {
        lastReportedValueRef.current = nextVal;
        if (onChange) onChange(nextVal);
      }
    },
    [totalSteps, min, step, onChange]
  );

  const handleScroll = useCallback(
    (event) => {
      if (!isUserScrollingRef.current) return;
      reportFromOffset(event.nativeEvent.contentOffset.x);
    },
    [reportFromOffset]
  );

  const handleScrollBeginDrag = useCallback(() => {
    if (settleTimerRef.current) {
      clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
    isUserScrollingRef.current = true;
  }, []);

  const handleMomentumScrollBegin = useCallback(() => {
    if (settleTimerRef.current) {
      clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
    isUserScrollingRef.current = true;
  }, []);

  const handleMomentumScrollEnd = useCallback(
    (event) => {
      if (settleTimerRef.current) {
        clearTimeout(settleTimerRef.current);
        settleTimerRef.current = null;
      }
      reportFromOffset(event.nativeEvent.contentOffset.x);
      isUserScrollingRef.current = false;
    },
    [reportFromOffset]
  );

  const handleScrollEndDrag = useCallback(
    (event) => {
      const x = event.nativeEvent.contentOffset.x;
      reportFromOffset(x);
      // Wait briefly in case momentum scroll begins right after finger lift
      if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
      settleTimerRef.current = setTimeout(() => {
        isUserScrollingRef.current = false;
      }, 120);
    },
    [reportFromOffset]
  );

  const ticks = useMemo(() => {
    return Array.from({ length: totalSteps + 1 }).map((_, idx) => {
      const val = Number((min + idx * step).toFixed(2));
      const isMajor = Math.abs(val % majorStep) < 0.001;
      return (
        <View key={idx} style={styles.tickCol}>
          {isMajor && (
            <Text style={[styles.tickLabel, font.tabular]}>
              {step < 1 ? val.toFixed(0) : val}
            </Text>
          )}
          <View
            style={[
              styles.tickBar,
              isMajor ? styles.tickBarMajor : styles.tickBarMinor,
            ]}
          />
        </View>
      );
    });
  }, [totalSteps, min, step, majorStep]);

  const displayVal = step < 1 ? clampedValue.toFixed(1) : String(Math.round(clampedValue));
  const sidePad = containerWidth > 0 ? Math.max(0, containerWidth / 2 - TICK_SPACING / 2) : 120;

  return (
    <View
      style={styles.wrap}
      onLayout={(e) => setContainerWidth(e.nativeEvent.layout.width)}
      accessibilityLabel={accessibilityLabel}
    >
      <View style={styles.valueRow}>
        <Text style={[styles.valueNum, font.tabular]}>{displayVal}</Text>
        {unit ? <Text style={styles.valueUnit}>{unit}</Text> : null}
      </View>

      <View style={styles.rulerTrack}>
        <View pointerEvents="none" style={styles.centerNeedle} />
        <ScrollView
          ref={scrollRef}
          horizontal
          nestedScrollEnabled
          showsHorizontalScrollIndicator={false}
          snapToInterval={TICK_SPACING}
          decelerationRate="fast"
          scrollEventThrottle={16}
          onScrollBeginDrag={handleScrollBeginDrag}
          onMomentumScrollBegin={handleMomentumScrollBegin}
          onMomentumScrollEnd={handleMomentumScrollEnd}
          onScrollEndDrag={handleScrollEndDrag}
          onScroll={handleScroll}
          contentContainerStyle={{
            paddingHorizontal: sidePad,
            alignItems: 'flex-end',
          }}
        >
          {ticks}
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: 16,
    padding: 4,
    borderWidth: 1,
    borderColor: colors.border,
  },
  valueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'center',
    gap: 5,
    paddingTop: 6,
    paddingBottom: 4,
  },
  valueNum: {
    fontSize: 26,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  valueUnit: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  rulerTrack: {
    position: 'relative',
    height: 52,
    borderRadius: 12,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
    justifyContent: 'flex-end',
  },
  centerNeedle: {
    position: 'absolute',
    top: 4,
    bottom: 0,
    left: '50%',
    marginLeft: -1,
    width: 2,
    backgroundColor: colors.primary,
    zIndex: 2,
    borderRadius: 2,
  },
  tickCol: {
    width: TICK_SPACING,
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingBottom: 4,
  },
  tickLabel: {
    position: 'absolute',
    top: 5,
    fontSize: 9,
    fontWeight: '600',
    color: colors.textTertiary,
    width: 28,
    textAlign: 'center',
  },
  tickBar: {
    width: 1.5,
    borderRadius: 1,
    backgroundColor: colors.borderHover || colors.border,
  },
  tickBarMinor: {
    height: 12,
  },
  tickBarMajor: {
    height: 20,
    backgroundColor: colors.textTertiary,
  },
});
