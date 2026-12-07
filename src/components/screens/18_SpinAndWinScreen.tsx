import React, { useEffect, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import { useEventStore } from '../../store/eventStore';
import {
  executeSpinRemote,
  fetchSpinSessionRemote,
} from '../../utils/supabaseClient';
import { SpinDiscountOption, SpinResult } from '../../types';
import {
  Sparkles,
  Gift,
  CheckCircle2,
  ShieldAlert,
  Copy,
  Check,
  Ticket,
  Award,
  Loader2,
  IndianRupee,
} from 'lucide-react';

const DEFAULT_WHEEL_COLORS = [
  '#2563EB',
  '#7C3AED',
  '#059669',
  '#D97706',
  '#EA580C',
  '#DB2777',
  '#DC2626',
  '#0891B2',
];

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeSlice(cx: number, cy: number, r: number, startAngle: number, endAngle: number) {
  const start = polarToCartesian(cx, cy, r, endAngle);
  const end = polarToCartesian(cx, cy, r, startAngle);
  const largeArc = endAngle - startAngle <= 180 ? '0' : '1';
  return [
    'M', cx, cy,
    'L', start.x, start.y,
    'A', r, r, 0, largeArc, 0, end.x, end.y,
    'Z',
  ].join(' ');
}

export const SpinAndWinScreen: React.FC = () => {
  const {
    selectedRegistration,
    selectedEvent,
    events,
    setSelectedRegistrationId,
    setScreen,
    showToast,
  } = useEventStore();

  const [loading, setLoading] = useState(true);
  const [accessError, setAccessError] = useState<string | null>(null);
  const [sessionReg, setSessionReg] = useState<any>(null);
  const [selectedCourseId, setSelectedCourseId] = useState<string>('');
  const [wheelOptions, setWheelOptions] = useState<SpinDiscountOption[]>([]);
  const [spinResult, setSpinResult] = useState<SpinResult | null>(null);
  const [isEnabled, setIsEnabled] = useState(true);

  const [isSpinning, setIsSpinning] = useState(false);
  const [showResultScreen, setShowResultScreen] = useState(false);
  const [spinError, setSpinError] = useState<string | null>(null);
  const [copiedCoupon, setCopiedCoupon] = useState(false);

  const wheelElRef = useRef<HTMLDivElement | null>(null);
  const rotationRef = useRef<number>(0);
  const rafRef = useRef<number | null>(null);

  const stopWheelAnimation = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  };

  useEffect(() => {
    return () => stopWheelAnimation();
  }, []);

  useEffect(() => {
    let active = true;

    const loadSession = async () => {
      setLoading(true);
      setAccessError(null);

      const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
      const urlSpinKey = params?.get('spin') || params?.get('code') || params?.get('reg');
      const lookupKey = urlSpinKey || selectedRegistration?.registration_code || selectedRegistration?.id;

      if (!lookupKey) {
        if (active) {
          setAccessError('Please complete the event registration form before accessing Spin & Win.');
          setLoading(false);
        }
        return;
      }

      const { data, error } = await fetchSpinSessionRemote(lookupKey);
      if (!active) return;

      if (error || !data) {
        setAccessError(
          error?.message || 'Valid registration not found. Please complete event registration first.'
        );
        setLoading(false);
        return;
      }

      setSessionReg(data.registration);
      setIsEnabled(Boolean(data.isEnabled));
      setSelectedCourseId(data.registration?.course_id || data.course?.id || data.courses?.[0]?.id || '');
      setWheelOptions(Array.isArray(data.wheelOptions) ? data.wheelOptions : []);
      if (data.registration?.id) {
        setSelectedRegistrationId(data.registration.id);
      }

      if (data.alreadySpun && data.spinResult) {
        setSpinResult(data.spinResult);
        setShowResultScreen(true);
      }

      setLoading(false);
    };

    loadSession();
    return () => {
      active = false;
    };
  }, [selectedRegistration?.id, selectedRegistration?.registration_code]);

  const handleSpinNow = async () => {
    if (isSpinning || spinResult || !sessionReg) return;
    setSpinError(null);
    setIsSpinning(true);
    stopWheelAnimation();

    // Immediately spin the wheel continuously while waiting for backend response
    let lastTime = performance.now();
    const spinStartTime = lastTime;
    const cruiseSpeed = 900; // degrees per second

    const tickLoadingSpin = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      const elapsed = (now - spinStartTime) / 1000;
      // Smooth ramp-up during the first 0.25s, then steady cruise speed
      const speedFactor = Math.min(1, elapsed / 0.25);
      rotationRef.current += cruiseSpeed * speedFactor * dt;
      if (wheelElRef.current) {
        wheelElRef.current.style.transform = `rotate(${rotationRef.current}deg)`;
      }
      rafRef.current = requestAnimationFrame(tickLoadingSpin);
    };
    rafRef.current = requestAnimationFrame(tickLoadingSpin);

    const { data, error } = await executeSpinRemote({
      registration_id: sessionReg.id,
      registration_code: sessionReg.registration_code,
      course_id: selectedCourseId || undefined,
    });

    if (error || !data) {
      stopWheelAnimation();
      // If user already spun (e.g. double click / concurrent request), reveal existing result
      if ((error as any)?.code === 'ALREADY_SPUN' && (error as any)?.spinResult) {
        setSpinResult((error as any).spinResult);
        setShowResultScreen(true);
        setIsSpinning(false);
        return;
      }
      setSpinError(error?.message || 'Could not execute spin. Please try again.');
      setIsSpinning(false);
      return;
    }

    const activeOptions = data.wheelOptions?.length ? data.wheelOptions : wheelOptions;
    if (data.wheelOptions?.length) {
      setWheelOptions(data.wheelOptions);
    }

    const sliceCount = Math.max(1, activeOptions.length);
    const sliceAngle = 360 / sliceCount;
    const winningIdx = Math.max(0, Math.min(sliceCount - 1, data.selectedOptionIndex || 0));

    // Slice center in SVG coordinates (0 deg = 12 o'clock, clockwise)
    const sliceCenterAngle = winningIdx * sliceAngle + sliceAngle / 2;
    // Rotate wheel clockwise so sliceCenterAngle aligns to 0 deg (12 o'clock pointer)
    const targetRemainder = (360 - (sliceCenterAngle % 360)) % 360;

    // Seamlessly continue forward from current rotation to the exact winning slice
    stopWheelAnimation();
    const startRotation = rotationRef.current;
    const currentMod = ((startRotation % 360) + 360) % 360;
    const deltaToTarget = (targetRemainder - currentMod + 360) % 360;
    const extraTurns = 3 * 360;
    const finalAngle = startRotation + extraTurns + deltaToTarget;
    const totalDelta = finalAngle - startRotation;
    const landDurationMs = 3600;
    const landStartTime = performance.now();

    const tickLandingSpin = (now: number) => {
      const progress = Math.min(1, (now - landStartTime) / landDurationMs);
      // Cubic ease-out smoothly decelerates from cruise speed down to rest
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = startRotation + totalDelta * eased;
      rotationRef.current = current;
      if (wheelElRef.current) {
        wheelElRef.current.style.transform = `rotate(${current}deg)`;
      }

      if (progress < 1) {
        rafRef.current = requestAnimationFrame(tickLandingSpin);
      } else {
        rafRef.current = null;
        setSpinResult(data.spinResult);
        setShowResultScreen(true);
        setIsSpinning(false);
        try {
          confetti({
            particleCount: 110,
            spread: 80,
            origin: { y: 0.55 },
          });
        } catch {}
      }
    };
    rafRef.current = requestAnimationFrame(tickLandingSpin);
  };

  const handleCopyCoupon = () => {
    if (!spinResult?.coupon_code) return;
    navigator.clipboard.writeText(spinResult.coupon_code);
    setCopiedCoupon(true);
    showToast(`Copied offer code ${spinResult.coupon_code}`);
    setTimeout(() => setCopiedCoupon(false), 2500);
  };

  const handleViewPass = () => {
    if (sessionReg?.registration_code) {
      try {
        const url = `${window.location.origin}/?code=${encodeURIComponent(sessionReg.registration_code)}`;
        window.history.pushState({ code: sessionReg.registration_code }, '', url);
      } catch {}
    }
    setScreen('16_registration_success');
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-[#071A33] via-[#0E2954] to-[#1463FF] flex items-center justify-center p-4">
        <div className="bg-white/10 backdrop-blur-md border border-white/20 rounded-3xl p-8 text-center text-white max-w-md w-full space-y-3">
          <Loader2 className="w-10 h-10 animate-spin mx-auto text-amber-300" />
          <p className="text-sm font-semibold">Loading your Spin & Win offer...</p>
        </div>
      </div>
    );
  }

  if (accessError || !sessionReg) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-3xl border border-slate-200 p-8 text-center shadow-lg space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-rose-50 text-rose-600 border border-rose-100 flex items-center justify-center mx-auto">
            <ShieldAlert className="w-7 h-7" />
          </div>
          <h2 className="text-xl font-extrabold text-slate-900">Registration Required</h2>
          <p className="text-xs text-slate-500 leading-relaxed">
            {accessError || 'You must complete an event registration before accessing the Spin & Win discount wheel.'}
          </p>
          <button
            type="button"
            onClick={() => {
              try {
                window.history.pushState({}, '', window.location.origin + '/');
              } catch {}
              setScreen('01_login');
            }}
            className="w-full py-3 px-4 rounded-xl bg-[#1463FF] hover:bg-[#0E4ED8] text-white text-xs font-bold transition-colors cursor-pointer"
          >
            Go to Home
          </button>
        </div>
      </div>
    );
  }

  const matchedSpinEvent =
    (selectedEvent?.id === sessionReg?.event_id ? selectedEvent : undefined) ||
    events.find((e) => e.id === sessionReg?.event_id);
  const afterRegistration =
    matchedSpinEvent?.settings?.after_registration ||
    sessionReg?.after_registration ||
    'ticket';
  const redirectUrl =
    matchedSpinEvent?.settings?.redirect_url ||
    sessionReg?.redirect_url ||
    '';

  if (!isEnabled && !spinResult) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-3xl border border-slate-200 p-8 text-center shadow-lg space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-blue-50 text-blue-600 border border-blue-100 flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-7 h-7" />
          </div>
          <h2 className="text-xl font-extrabold text-slate-900">
            {afterRegistration === 'message' ? 'Completed Successfully!' : 'Registration Confirmed!'}
          </h2>
          <p className="text-xs text-slate-500 leading-relaxed">
            Your registration (<strong>{sessionReg.registration_code}</strong>) is confirmed. The Spin & Win offer is currently paused.
          </p>
          {afterRegistration === 'ticket' && (
            <button
              type="button"
              onClick={handleViewPass}
              className="w-full py-3 px-4 rounded-xl bg-[#1463FF] hover:bg-[#0E4ED8] text-white text-xs font-bold transition-colors cursor-pointer"
            >
              View Event Pass
            </button>
          )}
        </div>
      </div>
    );
  }

  // Stage 2: Winning Result Screen
  if (showResultScreen && spinResult) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-[#071A33] via-[#0F2A54] to-[#1D4ED8] py-8 px-4 flex items-center justify-center">
        <div className="w-full max-w-lg bg-white rounded-3xl shadow-2xl overflow-hidden border border-white/20 animate-fade-in">
          {/* Celebratory Hero */}
          <div className="bg-gradient-to-r from-[#1463FF] via-[#2563EB] to-[#4F46E5] p-6 sm:p-8 text-center text-white relative overflow-hidden">
            <div className="absolute -top-12 -right-12 w-36 h-36 rounded-full bg-white/10 blur-2xl" />
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-400/20 border border-amber-300/40 text-amber-200 text-xs font-extrabold uppercase tracking-wider mb-3">
              <Award className="w-4 h-4 text-amber-300" />
              <span>Exclusive Course Offer Unlocked</span>
            </div>

            <h1 className="text-2xl sm:text-3xl font-black tracking-tight">
              Congratulations! You Won!
            </h1>

            <div className="my-4 inline-block px-6 py-2.5 rounded-2xl bg-gradient-to-r from-amber-400 to-orange-500 text-slate-950 font-black text-3xl sm:text-4xl shadow-lg tracking-tight">
              {spinResult.winning_discount_percentage}% OFF
            </div>

            <p className="text-xs sm:text-sm text-blue-100 font-medium max-w-md mx-auto">
              You have unlocked an exclusive{' '}
              <strong className="text-white">{spinResult.winning_discount_percentage}% OFF</strong>{' '}
              on whichever course you choose!
            </p>
          </div>

          {/* Discount Message & Coupon Card */}
          <div className="p-6 sm:p-8 space-y-5">
            <div className="bg-emerald-50/80 rounded-2xl border border-emerald-200 p-4 sm:p-5 text-center space-y-1.5">
              <div className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-emerald-700">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Offer Valid On All Courses</span>
              </div>
              <p className="text-xs sm:text-sm font-bold text-slate-800 leading-relaxed">
                Whichever course you choose, you will get{' '}
                <span className="text-emerald-700 font-black">
                  {spinResult.winning_discount_percentage}% OFF
                </span>{' '}
                on the course fee!
              </p>
            </div>

            {/* Coupon / Offer Code */}
            <div className="bg-[#F8FAFC] border border-[#DCE5F0] rounded-2xl p-3.5 flex items-center justify-between gap-3">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Offer / Coupon Code • Reg ID: {spinResult.registration_code || sessionReg.registration_code}
                </div>
                <div className="text-sm sm:text-base font-mono font-extrabold text-[#071A33] mt-0.5">
                  {spinResult.coupon_code}
                </div>
              </div>
              <button
                type="button"
                onClick={handleCopyCoupon}
                className="h-9 px-3 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-xs font-bold text-slate-700 flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                {copiedCoupon ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedCoupon ? 'Copied' : 'Copy Code'}</span>
              </button>
            </div>

            {/* Admission Team Lead Notice */}
            <div className="p-4 rounded-2xl bg-blue-50 border border-blue-200 text-blue-900 text-xs leading-relaxed flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-[#1463FF] shrink-0 mt-0.5" />
              <span className="font-semibold">
                Your discount offer has been successfully registered. Our admission team will contact you soon.
              </span>
            </div>

            {afterRegistration === 'ticket' && (
              <button
                type="button"
                onClick={handleViewPass}
                className="w-full py-3 px-4 rounded-xl bg-[#071A33] hover:bg-[#0E2B52] text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Ticket className="w-4 h-4" />
                <span>View Event Registration Pass</span>
              </button>
            )}
            {afterRegistration === 'message' && (
              <button
                type="button"
                onClick={handleViewPass}
                className="w-full py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Complete & View Confirmation</span>
              </button>
            )}
            {afterRegistration === 'redirect' && redirectUrl && (
              <a
                href={redirectUrl}
                className="w-full py-3 px-4 rounded-xl bg-[#071A33] hover:bg-[#0E2B52] text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <span>Continue</span>
              </a>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Stage 1: Congratulations Intro + Animated Spin Wheel
  const sliceCount = Math.max(1, wheelOptions.length);
  const sliceAngle = 360 / sliceCount;

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#071A33] via-[#0D274D] to-[#1463FF] py-8 px-4 flex items-center justify-center">
      <div className="w-full max-w-2xl bg-white rounded-3xl shadow-2xl overflow-hidden border border-white/15">
        {/* Top Congratulations Banner */}
        <div className="bg-gradient-to-r from-[#071A33] via-[#0F2C59] to-[#1463FF] px-6 py-7 text-center text-white relative overflow-hidden">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 border border-white/20 text-amber-300 text-[11px] font-bold uppercase tracking-wider mb-3">
            <Gift className="w-3.5 h-3.5" />
            <span>Registration ID: {sessionReg.registration_code}</span>
          </div>

          <h1 className="text-2xl sm:text-4xl font-black tracking-tight">
            Congratulations!
          </h1>
          <p className="text-base sm:text-lg font-bold text-amber-300 mt-1">
            You've unlocked a special offer!
          </p>
          <p className="text-xs sm:text-sm text-blue-100 mt-1.5 max-w-md mx-auto">
            Spin the wheel and discover your exclusive course discount.
          </p>
        </div>

        <div className="p-6 sm:p-8 flex flex-col items-center space-y-6">
          {sessionReg.course_name && (
            <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-blue-50 border border-blue-200 text-xs font-bold text-[#1463FF]">
              <IndianRupee className="w-3.5 h-3.5" />
              <span>Course: {sessionReg.course_name}</span>
            </div>
          )}

          {/* Animated SVG Spinning Wheel */}
          <div className="relative flex items-center justify-center my-2">
            {/* Top Pointer Pin (12 o'clock) */}
            <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 z-20 drop-shadow-lg">
              <svg width="34" height="38" viewBox="0 0 34 38">
                <polygon
                  points="17,36 3,6 31,6"
                  fill="#F59E0B"
                  stroke="#071A33"
                  strokeWidth="3"
                  strokeLinejoin="round"
                />
                <circle cx="17" cy="9" r="4" fill="#FFFFFF" />
              </svg>
            </div>

            {/* Outer Rim Shadow */}
            <div className="p-3 rounded-full bg-gradient-to-br from-[#071A33] to-[#1E3A8A] shadow-[0_14px_45px_rgba(7,26,51,0.35)] border-4 border-amber-400">
              <div
                ref={wheelElRef}
                className="w-[290px] h-[290px] sm:w-[340px] sm:h-[340px] rounded-full overflow-hidden will-change-transform"
              >
                <svg viewBox="0 0 400 400" className="w-full h-full">
                  {wheelOptions.map((opt, idx) => {
                    const start = idx * sliceAngle;
                    const end = start + sliceAngle;
                    const midAngle = start + sliceAngle / 2;
                    const color = opt.color || DEFAULT_WHEEL_COLORS[idx % DEFAULT_WHEEL_COLORS.length];
                    const textPos = polarToCartesian(200, 200, 130, midAngle);

                    return (
                      <g key={opt.id || idx}>
                        <path
                          d={describeSlice(200, 200, 198, start, end)}
                          fill={color}
                          stroke="#FFFFFF"
                          strokeWidth="2.5"
                        />
                        <text
                          x={textPos.x}
                          y={textPos.y}
                          fill="#FFFFFF"
                          fontSize={sliceCount > 7 ? '14' : '16'}
                          fontWeight="800"
                          textAnchor="middle"
                          dominantBaseline="middle"
                          transform={`rotate(${midAngle - 90}, ${textPos.x}, ${textPos.y})`}
                          style={{ textShadow: '0 1px 3px rgba(0,0,0,0.45)' }}
                        >
                          {opt.label || `${opt.discount_percentage}% OFF`}
                        </text>
                      </g>
                    );
                  })}
                  {/* Center Hub */}
                  <circle cx="200" cy="200" r="34" fill="#071A33" stroke="#FBBF24" strokeWidth="5" />
                  <circle cx="200" cy="200" r="10" fill="#FBBF24" />
                </svg>
              </div>
            </div>
          </div>

          {spinError && (
            <div className="w-full max-w-sm p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold text-center">
              {spinError}
            </div>
          )}

          {/* SPIN NOW CTA */}
          <button
            type="button"
            disabled={isSpinning || wheelOptions.length === 0}
            onClick={handleSpinNow}
            className="w-full max-w-sm py-4 px-6 rounded-2xl bg-gradient-to-r from-[#FF7A00] to-[#F59E0B] hover:brightness-105 active:scale-98 disabled:opacity-60 disabled:cursor-not-allowed text-white font-black text-base tracking-wide shadow-[0_10px_25px_rgba(255,122,0,0.35)] flex items-center justify-center gap-2.5 transition-all cursor-pointer"
          >
            {isSpinning ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin" />
                <span>SPINNING THE WHEEL...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-5 h-5" />
                <span>SPIN NOW</span>
              </>
            )}
          </button>

          <p className="text-[11px] text-slate-400 font-medium text-center">
            One spin per registration • Offer calculated & locked securely for{' '}
            <strong className="text-slate-600">{sessionReg.student_name}</strong>
          </p>
        </div>
      </div>
    </div>
  );
};
