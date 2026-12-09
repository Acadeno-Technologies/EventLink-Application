import React, { useState, useRef, useEffect } from 'react';
import { useEventStore } from '../../store/eventStore';
import { fetchPublicSpinConfigRemote } from '../../utils/supabaseClient';
import { 
  Calendar, 
  MapPin, 
  Clock, 
  ArrowRight, 
  ArrowLeft,
  LayoutDashboard,
  AlertCircle,
  Upload,
  Bot,
  CheckCircle2
} from 'lucide-react';

import { Registration } from '../../types';
import { RegistrationClosedScreen } from './17_RegistrationClosedScreen';
import { toTitleCase, toSentenceCase } from '../../utils/textUtils';
import { isEventRegistrationClosed } from '../../utils/eventStatusUtils';

export const PublicRegistrationScreen: React.FC = () => {
  const { 
    selectedEvent, 
    eventRegistrations, 
    submitRegistration, 
    setScreen, 
    setSelectedRegistrationId,
    currentUser,
    isEventLoading
  } = useEventStore();

  const [formData, setFormData] = useState<Record<string, any>>({});

  const [isSubmitting, setIsSubmitting] = useState(false);
  const isSubmittingRef = useRef(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [existingDuplicateReg, setExistingDuplicateReg] = useState<Registration | null>(null);
  const [spinCampaignEnabled, setSpinCampaignEnabled] = useState<boolean>(false);

  useEffect(() => {
    let active = true;
    const eventIdForConfig = selectedEvent?.id;
    fetchPublicSpinConfigRemote(eventIdForConfig).then(({ data }) => {
      if (!active || !data) return;
      const eventSpinAllowed = Boolean(selectedEvent?.spin_enabled);
      setSpinCampaignEnabled(Boolean(data.isEnabled && eventSpinAllowed));
    }).catch(() => {});
    return () => { active = false; };
  }, [selectedEvent?.id, selectedEvent?.spin_enabled]);

  // If initial event is loading from cloud, display smooth loading skeleton instead of flashing fallback
  if (isEventLoading && !selectedEvent) {
    return (
      <div className="min-h-screen bg-slate-50 py-10 px-4 sm:px-6 flex flex-col justify-center items-center relative">
        <div className="w-full max-w-lg bg-white rounded-3xl shadow-2xl overflow-hidden border border-slate-200/80 p-8 text-center animate-pulse">
          <div className="w-full h-48 bg-slate-100 rounded-2xl mb-6 flex flex-col items-center justify-center gap-3 border border-slate-200">
            <div className="w-8 h-8 border-3 border-blue-600 border-t-transparent rounded-full animate-spin" />
            <span className="text-xs font-semibold text-slate-500">Loading Event Details...</span>
          </div>
          <div className="h-6 bg-slate-200 rounded-lg w-3/4 mx-auto mb-3" />
          <div className="h-4 bg-slate-100 rounded-lg w-1/2 mx-auto mb-6" />
          <div className="space-y-3">
            <div className="h-10 bg-slate-50 rounded-xl" />
            <div className="h-10 bg-slate-50 rounded-xl" />
            <div className="h-10 bg-slate-50 rounded-xl" />
          </div>
        </div>
      </div>
    );
  }

  if (!selectedEvent) {
    const hasPublicEventParam = typeof window !== 'undefined' && Boolean(
      new URLSearchParams(window.location.search).get('event') ||
      new URLSearchParams(window.location.search).get('e') ||
      new URLSearchParams(window.location.search).get('event_id') ||
      new URLSearchParams(window.location.search).get('slug')
    );

    if (hasPublicEventParam) {
      return <RegistrationClosedScreen />;
    }

    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 p-8 text-center shadow-sm">
          <div className="w-12 h-12 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto mb-4 border border-blue-100 shadow-2xs">
            <Calendar className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-bold text-slate-800 font-display">No Active Event Selected</h2>
          <p className="text-xs text-slate-500 mt-2 mb-6">
            The event registration link is not currently active or no event has been published in this database yet.
          </p>
          <button
            onClick={() => setScreen('02_dashboard')}
            className="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-xl transition-colors"
          >
            Go to Admin Dashboard
          </button>
        </div>
      </div>
    );
  }

  // If event is closed (manually, or past registration_closes_at date, or capacity full), render RegistrationClosedScreen
  if (isEventRegistrationClosed(selectedEvent, eventRegistrations?.length)) {
    return <RegistrationClosedScreen />;
  }

  const evt = selectedEvent;

  const theme = evt.theme || {
    colors: {
      primary: '#2563EB',
      background: '#F8FAFC',
      text: '#0F172A',
      button: '#FF7A00',
      buttonText: '#FFFFFF'
    },
    typography: { fontFamily: 'Plus Jakarta Sans' }
  };

  const isPhoneField = (f: any) => {
    return f.type === 'phone' || f.id === 'f_phone' || /phone|mobile|contact|whatsapp/i.test(f.label || '');
  };

  const isEmailField = (f: any) => {
    return f.type === 'email' || f.id === 'f_email' || /email|mail/i.test(f.label || '');
  };

  const GMAIL_TYPOS = new Set([
    'gma.com', 'gm.cm', 'gm.com', 'gmai.com', 'gamil.com', 'gmaill.com', 'gmial.com', 'gmal.com',
    'gmaul.com', 'gmaio.com', 'gmali.com', 'gnail.com', 'gmil.com', 'gemail.com', 'gimail.com',
    'gmai.co', 'gmail.cm', 'gmail.co', 'gmail.cok', 'gmail.con', 'gmail.comm', 'gmail.om',
    'gmail.ceo', 'gmail.c', 'gmai.in', 'gma.in', 'gmai.org', 'gmail.ocm', 'gmail.vom', 'gmail.xom'
  ]);
  const YAHOO_TYPOS = new Set([
    'yaho.com', 'yaho.co', 'yahoo.cm', 'yahoo.co', 'yahoo.con', 'yahoo.cok', 'yahoo.ceo',
    'yhoo.com', 'yaho.in', 'yahho.com', 'yaoo.com'
  ]);
  const OUTLOOK_TYPOS = new Set([
    'outlok.com', 'outloo.com', 'outllok.com', 'outlook.cm', 'outlook.co', 'outlook.con',
    'outlook.cok', 'outlook.ceo', 'outlok.in'
  ]);
  const HOTMAIL_TYPOS = new Set([
    'hotmial.com', 'hotmai.com', 'hotmal.com', 'hotmail.cm', 'hotmail.co', 'hotmail.con',
    'hotmail.cok', 'hotmail.ceo'
  ]);

  const VALID_TLDS = new Set([
    'com', 'in', 'org', 'net', 'edu', 'gov', 'io', 'ai', 'co', 'me', 'tech', 'dev', 'app', 'info',
    'biz', 'online', 'store', 'site', 'agency', 'global', 'pro', 'name', 'xyz', 'cloud', 'club',
    'academy', 'institute', 'college', 'school', 'studio', 'design', 'digital', 'solutions',
    'services', 'systems', 'center', 'group', 'team', 'work', 'world', 'asia',
    'co.in', 'ac.in', 'edu.in', 'gov.in', 'net.in', 'org.in', 'res.in', 'ernet.in', 'nic.in', 'gen.in', 'ind.in',
    'us', 'uk', 'co.uk', 'ac.uk', 'org.uk', 'ca', 'au', 'com.au', 'de', 'fr', 'sg', 'com.sg', 'ae', 'nz', 'eu',
    'jp', 'nl', 'ch', 'se', 'it', 'es', 'br', 'pk', 'bd', 'lk', 'my', 'ph', 'id', 'sa', 'qa', 'om', 'kw', 'bh'
  ]);

  const validateEmailWithDetails = (emailStr: string): { isValid: boolean; errorMsg?: string; suggestion?: string } => {
    const clean = String(emailStr || '').trim().toLowerCase();
    if (!clean) return { isValid: false, errorMsg: 'Email is required' };

    if (clean.includes('..')) {
      return { isValid: false, errorMsg: 'Invalid email format (consecutive dots)' };
    }

    const basicRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
    if (!basicRegex.test(clean)) {
      return { isValid: false, errorMsg: 'Invalid email format (e.g. name@gmail.com)' };
    }

    const [localPart, domain] = clean.split('@');
    if (!localPart || !domain || localPart.startsWith('.') || localPart.endsWith('.')) {
      return { isValid: false, errorMsg: 'Invalid email format (e.g. name@gmail.com)' };
    }

    const domainParts = domain.split('.');
    if (domainParts.some((p) => !p || p.startsWith('-') || p.endsWith('-'))) {
      return { isValid: false, errorMsg: 'Invalid domain name' };
    }

    // Check common email provider typos (including gmail.cok, gmail.ceo, gmail.co, gmail.cm, etc.)
    if (GMAIL_TYPOS.has(domain) || (domain.startsWith('gmail.') && domain !== 'gmail.com')) {
      return {
        isValid: false,
        errorMsg: 'Did you mean @gmail.com?',
        suggestion: 'Did you mean @gmail.com?'
      };
    }
    if (YAHOO_TYPOS.has(domain)) {
      return {
        isValid: false,
        errorMsg: 'Did you mean @yahoo.com?',
        suggestion: 'Did you mean @yahoo.com?'
      };
    }
    if (OUTLOOK_TYPOS.has(domain)) {
      return {
        isValid: false,
        errorMsg: 'Did you mean @outlook.com?',
        suggestion: 'Did you mean @outlook.com?'
      };
    }
    if (HOTMAIL_TYPOS.has(domain)) {
      return {
        isValid: false,
        errorMsg: 'Did you mean @hotmail.com?',
        suggestion: 'Did you mean @hotmail.com?'
      };
    }

    // Validate domain extension (1-part or 2-part TLD such as .com, .in, .co.in, .ac.in)
    const lastPart = domainParts[domainParts.length - 1];
    const lastTwoParts = domainParts.length >= 2 ? domainParts.slice(-2).join('.') : '';
    if (!VALID_TLDS.has(lastTwoParts) && !VALID_TLDS.has(lastPart)) {
      return {
        isValid: false,
        errorMsg: `Invalid domain extension (.${lastPart})`
      };
    }

    return { isValid: true, errorMsg: '✓ Valid Format' };
  };

  const validateIndianMobile = (phoneStr: string): { isValid: boolean; errorMsg: string } => {
    let digits = String(phoneStr || '').replace(/\D/g, '');
    if (digits.length === 12 && digits.startsWith('91')) {
      digits = digits.slice(2);
    } else if (digits.length === 11 && digits.startsWith('0')) {
      digits = digits.slice(1);
    }

    if (digits.length === 0) {
      return { isValid: false, errorMsg: 'Mobile number required' };
    }
    if (digits.length < 10) {
      return { isValid: false, errorMsg: `${digits.length}/10 digits` };
    }
    if (digits.length === 10) {
      if (!/^[6-9]/.test(digits)) {
        return { isValid: false, errorMsg: 'Must start with 6, 7, 8, or 9' };
      }
      return { isValid: true, errorMsg: '✓ Valid Mobile' };
    }
    return { isValid: true, errorMsg: '✓ Valid Mobile' };
  };

  const handleFieldChange = (fieldId: string, val: any, fieldType?: string) => {
    if (fieldType === 'phone' || fieldId === 'f_phone' || /phone|mobile/i.test(fieldId)) {
      const digitsOnly = String(val || '').replace(/\D/g, '').slice(0, 10);
      setFormData(prev => ({ ...prev, [fieldId]: digitsOnly }));
      return;
    }

    // If it's email, trim spaces
    if (fieldType === 'email' || fieldId === 'f_email') {
      setFormData(prev => ({ ...prev, [fieldId]: String(val).trim() }));
      return;
    }

    // If it's textarea / bio / notes, convert using sentence case
    if (fieldType === 'textarea' || /bio|notes|about|reason|describe/i.test(fieldId)) {
      setFormData(prev => ({ ...prev, [fieldId]: typeof val === 'string' ? toSentenceCase(val) : val }));
      return;
    }

    // For all general text inputs (Full Name, College, Company, Designation, City, etc.), convert small letters to Title Case
    if (typeof val === 'string' && fieldType !== 'number' && fieldType !== 'date' && fieldType !== 'file') {
      setFormData(prev => ({ ...prev, [fieldId]: toTitleCase(val) }));
      return;
    }

    setFormData(prev => ({ ...prev, [fieldId]: val }));
  };

  const getSuggestedDomain = (suggestion: string) => {
    if (suggestion.includes('@yahoo.com')) return '@yahoo.com';
    if (suggestion.includes('@outlook.com')) return '@outlook.com';
    if (suggestion.includes('@hotmail.com')) return '@hotmail.com';
    return '@gmail.com';
  };

  const handleApplyEmailSuggestion = (fieldId: string, currentVal: string, suggestion: string) => {
    const localPart = currentVal.split('@')[0] || '';
    handleFieldChange(fieldId, `${localPart}${getSuggestedDomain(suggestion)}`, 'email');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting || isSubmittingRef.current) return;
    setErrorMessage(null);

    if (evt.form_schema) {
      for (const field of evt.form_schema) {
        const val = formData[field.id];
        
        // Check required fields
        if (field.required && (!val || String(val).trim() === '')) {
          setErrorMessage(`Please fill out the required field: "${field.label}"`);
          return;
        }

        // Email validation
        if (isEmailField(field) && val) {
          const emailCheck = validateEmailWithDetails(val);
          if (!emailCheck.isValid) {
            if (emailCheck.suggestion) {
              setErrorMessage(`Invalid email domain for "${field.label}". ${emailCheck.suggestion}`);
            } else {
              setErrorMessage(`Please enter a valid email address (e.g. name@gmail.com) for "${field.label}".`);
            }
            return;
          }
        }

        // Phone validation: Indian mobile starts with 6-9 and exactly 10 digits
        if (isPhoneField(field) && val) {
          const phoneCheck = validateIndianMobile(val);
          if (!phoneCheck.isValid) {
            setErrorMessage(`Invalid mobile number for "${field.label}". Indian numbers must be 10 digits and start with 6, 7, 8, or 9.`);
            return;
          }
        }
      }
    }

    // Fallback checks for direct fields if not covered in schema
    if (formData.f_email) {
      const emailCheck = validateEmailWithDetails(formData.f_email);
      if (!emailCheck.isValid) {
        setErrorMessage(emailCheck.suggestion ? `Invalid email. ${emailCheck.suggestion}` : 'Please enter a valid email address format (e.g. name@gmail.com).');
        return;
      }
    }

    if (formData.f_phone) {
      const phoneCheck = validateIndianMobile(formData.f_phone);
      if (!phoneCheck.isValid) {
        setErrorMessage('Please enter a valid 10-digit Indian mobile number starting with 6, 7, 8, or 9.');
        return;
      }
    }

    // Lock submission synchronously right away to block duplicate clicks / enter key presses
    isSubmittingRef.current = true;
    setIsSubmitting(true);

    // 1. Dynamic Phone Extraction across all possible schema IDs and form keys
    let rawPhone = '';
    if (evt.form_schema) {
      const phoneField = evt.form_schema.find((f: any) => isPhoneField(f));
      if (phoneField && formData[phoneField.id]) {
        rawPhone = String(formData[phoneField.id]).replace(/[^\d+]/g, '');
      }
    }
    if (!rawPhone) {
      for (const [key, val] of Object.entries(formData)) {
        if (/(phone|mobile|contact|whatsapp|tel|cell)/i.test(key) && val) {
          rawPhone = String(val).replace(/[^\d+]/g, '');
          break;
        }
      }
    }
    if (!rawPhone && formData.f_phone) {
      rawPhone = String(formData.f_phone).replace(/[^\d+]/g, '');
    }
    // Catch-all: check if any entered field value contains 7-15 digits
    if (!rawPhone) {
      for (const [, val] of Object.entries(formData)) {
        if (typeof val === 'string' || typeof val === 'number') {
          const digits = String(val).replace(/\D/g, '');
          if (digits.length >= 7 && digits.length <= 15) {
            rawPhone = digits;
            break;
          }
        }
      }
    }

    // 2. Dynamic Email Extraction
    let rawEmail = '';
    if (evt.form_schema) {
      const emailField = evt.form_schema.find((f: any) => isEmailField(f));
      if (emailField && formData[emailField.id]) {
        rawEmail = String(formData[emailField.id]).trim();
      }
    }
    if (!rawEmail) {
      for (const [key, val] of Object.entries(formData)) {
        if ((/(email|mail)/i.test(key) || (typeof val === 'string' && val.includes('@'))) && val) {
          rawEmail = String(val).trim();
          break;
        }
      }
    }
    if (!rawEmail && formData.f_email) {
      rawEmail = String(formData.f_email).trim();
    }

    // 3. Dynamic Name Extraction
    let rawName = '';
    if (evt.form_schema) {
      const nameField = evt.form_schema.find((f: any) => f.id === 'f_name' || /(full[\s_]?name|first[\s_]?name|participant|student|attendee|name)/i.test(f.label || ''));
      if (nameField && formData[nameField.id]) {
        rawName = String(formData[nameField.id]).trim();
      }
    }
    if (!rawName) {
      for (const [key, val] of Object.entries(formData)) {
        if (/(name|attendee|student)/i.test(key) && val && typeof val === 'string' && val.trim().length > 0) {
          rawName = String(val).trim();
          break;
        }
      }
    }
    if (!rawName) {
      const firstTextField = evt.form_schema?.find((f: any) => f.type === 'text');
      if (firstTextField && formData[firstTextField.id]) {
        rawName = String(formData[firstTextField.id]).trim();
      }
    }

    const formattedPhone = rawPhone ? (rawPhone.startsWith('+') ? rawPhone : `+91 ${rawPhone}`) : '—';
    const finalName = rawName || 'Participant';
    const finalEmail = rawEmail || 'attendee@example.com';

    try {
      const newReg = await submitRegistration(evt.id, {
        name: finalName,
        email: finalEmail,
        phone: formattedPhone,
        responses: {
          ...formData,
        },
        source: 'direct',
      });

      setSelectedRegistrationId(newReg.id);
      if (spinCampaignEnabled) {
        try {
          const spinUrl = `${window.location.origin}/?spin=${encodeURIComponent(newReg.registration_code)}`;
          window.history.pushState({ spin: newReg.registration_code }, '', spinUrl);
        } catch (historyErr) {
          console.warn('history.pushState notice:', historyErr);
        }
        setScreen('18_spin_win');
      } else if (evt.settings?.after_registration === 'redirect' && evt.settings?.redirect_url) {
        window.location.href = evt.settings.redirect_url;
      } else {
        try {
          const newUrl = `${window.location.origin}/?code=${encodeURIComponent(newReg.registration_code)}`;
          window.history.pushState({ code: newReg.registration_code }, '', newUrl);
        } catch (historyErr) {
          console.warn('history.pushState notice:', historyErr);
        }
        setScreen('16_registration_success');
      }
    } catch (err: any) {
      console.error('Registration error:', err);
      const isClosedError = err?.code === 'EVENT_CLOSED' || err?.code === 'CAPACITY_REACHED';
      if (isClosedError) {
        setScreen('17_registration_closed');
        return;
      }
      const isDuplicate = err?.code === 'ALREADY_REGISTERED' || (err?.message && err.message.toLowerCase().includes('already registered'));
      if (isDuplicate) {
        const existing = err?.existingRegistration || eventRegistrations.find((r: any) => {
          const rEmail = (r.email || r.responses?.email || r.responses?.f_email || '').toLowerCase().trim();
          return rEmail && rEmail === finalEmail.toLowerCase().trim();
        });
        setExistingDuplicateReg(existing || null);
        setErrorMessage(
          err?.message || `The email "${finalEmail}" is already registered for this event. Each participant can only register once.`
        );
      } else {
        setExistingDuplicateReg(null);
        setErrorMessage(err?.message || 'Failed to complete registration. Please try again.');
      }
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <div 
      className="min-h-screen py-8 px-4 sm:px-6 flex flex-col justify-center items-center relative"
      style={{
        backgroundColor: theme.colors.background || '#F8FAFC',
        color: theme.colors.text || '#0F172A',
        fontFamily: theme.typography.fontFamily || 'Plus Jakarta Sans',
      }}
    >
      {/* Main Ticket-style Container */}
      <div className="w-full max-w-lg bg-white rounded-3xl shadow-2xl overflow-hidden border border-slate-200/80 transition-all">
        
        {/* Uploaded Event Banner / Poster */}
        {(evt.banner_url || evt.theme?.banner_url) && (
          <div
            className="w-full relative overflow-hidden"
            style={{ backgroundColor: theme.colors.primary }}
          >
            <img 
              src={evt.banner_url || evt.theme?.banner_url} 
              alt={evt.name || 'Event cover'} 
              className="block w-full h-auto max-h-[420px] object-cover transition-all"
              loading="eager"
            />
          </div>
        )}

        {/* Event Header Banner — only shown when Event Name is provided */}
        {Boolean(evt.name && evt.name.trim()) && (
          <div 
            className="p-6 sm:p-8 text-white relative overflow-hidden"
            style={{ backgroundColor: theme.colors.primary }}
          >
            {/* Subtle background glow */}
            <div className="absolute -right-10 -bottom-10 w-40 h-40 bg-white/10 rounded-full blur-2xl" />

            <h1 className="text-2xl sm:text-3xl font-extrabold leading-tight tracking-tight mb-3 font-display">
              {evt.name}
            </h1>

            <div className="space-y-1.5 text-xs text-white/90">
              {(evt.start_date || evt.start_time) && (
                <div className="flex items-center gap-2">
                  <Calendar className="w-4 h-4 shrink-0 text-white/80" />
                  <span className="font-medium">
                    {[
                      evt.start_date || null,
                      evt.start_time ? `${evt.start_time}${evt.end_time ? ` - ${evt.end_time}` : ''}` : null,
                    ].filter(Boolean).join(' • ')}
                  </span>
                </div>
              )}
              {Boolean(evt.venue && evt.venue.trim()) && (
                <a
                  href="https://share.google/DUvnFnW6buz6xdoAZ"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-2 hover:underline hover:text-white transition-all cursor-pointer group"
                  title="Click to view location on Google Maps"
                >
                  <MapPin className="w-4 h-4 shrink-0 text-white/80 group-hover:text-white" />
                  <span className="font-medium underline decoration-white/40 group-hover:decoration-white">{evt.venue}</span>
                </a>
              )}
            </div>
          </div>
        )}

        {/* Form Body */}
        <div className="p-6 sm:p-8">
          {evt.short_description && evt.short_description.trim() && (
            <p 
              className="text-xs leading-relaxed mb-6 font-medium"
              style={{ color: theme.colors.text || '#475569', opacity: 0.85 }}
            >
              {evt.short_description}
            </p>
          )}

          {/* Duplicate Registration Warning Banner */}
          {errorMessage && existingDuplicateReg && (
            <div className="mb-5 p-4 rounded-2xl bg-amber-50 border-2 border-amber-300 text-amber-950 text-xs shadow-md animate-shake">
              <div className="flex items-start gap-3">
                <AlertCircle className="w-5 h-5 shrink-0 text-amber-600 mt-0.5" />
                <div className="space-y-2 flex-1">
                  <div>
                    <h3 className="font-bold text-amber-950 text-sm">Already Registered</h3>
                    <p className="text-xs text-amber-800 mt-0.5 leading-relaxed">
                      {errorMessage}
                    </p>
                  </div>
                  {existingDuplicateReg.registration_code && (
                    <div className="bg-white p-3 rounded-xl border border-amber-200 flex items-center justify-between shadow-2xs mt-2">
                      <div>
                        <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider block">
                          {evt.settings?.after_registration === 'message' ? 'Registration ID' : 'Your Ticket Pass'}
                        </span>
                        <span className="text-xs font-mono font-extrabold text-blue-700">{existingDuplicateReg.registration_code}</span>
                      </div>
                      {evt.settings?.after_registration !== 'message' && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedRegistrationId(existingDuplicateReg.id);
                            setScreen('16_registration_success');
                          }}
                          className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-lg transition-all shadow-xs flex items-center gap-1 cursor-pointer"
                        >
                          <span>View My Pass</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Regular Error Alert */}
          {errorMessage && !existingDuplicateReg && (
            <div className="mb-5 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2 animate-shake shadow-xs">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-500" />
              <span className="font-medium">{errorMessage}</span>
            </div>
          )}

          {/* Submitting Loading Status Banner */}
          {isSubmitting && (
            <div className="mb-5 p-4 bg-gradient-to-r from-blue-50 via-indigo-50 to-blue-50 border-2 border-blue-400 rounded-2xl text-blue-950 text-xs flex items-center gap-3 shadow-md animate-pulse">
              <div className="w-6 h-6 border-3 border-blue-600 border-t-transparent rounded-full animate-spin shrink-0" />
              <div className="space-y-0.5">
                <p className="font-bold text-blue-950 text-sm flex items-center gap-1.5">
                  <span>⏳ Securing your registration pass...</span>
                </p>
                <p className="text-xs text-blue-800 leading-tight">
                  Please wait a moment while we verify your details and generate your ticket. Please do not refresh or press submit again.
                </p>
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <fieldset disabled={isSubmitting} className="contents space-y-4">
              {/* Dynamic fields */}
              {evt.form_schema?.map((f: any) => {
                const val = formData[f.id] || '';
                const isPhone = isPhoneField(f);
                const isEmail = isEmailField(f);
                const phoneCheck = isPhone ? validateIndianMobile(val) : { isValid: true, errorMsg: '' };
                const emailCheck = isEmail ? validateEmailWithDetails(val) : { isValid: true, errorMsg: '' };

                return (
                  <div key={f.id} className="space-y-1">
                    <div className="flex items-center justify-between">
                      <label 
                        className="block text-xs font-bold"
                        style={{ color: theme.colors.text || '#1E293B' }}
                      >
                        {f.label} {f.required && <span className="text-rose-500">*</span>}
                      </label>

                      {/* Live helper badge for Email */}
                      {isEmail && val.length > 0 && (
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full transition-all ${
                          emailCheck.isValid 
                            ? 'bg-emerald-50 text-emerald-600 border border-emerald-200' 
                            : 'bg-rose-50 text-rose-600 border border-rose-200'
                        }`}>
                          {emailCheck.isValid ? '✓ Valid Format' : emailCheck.suggestion || emailCheck.errorMsg || 'Invalid format'}
                        </span>
                      )}
                    </div>

                    {/* Field Types renderer */}
                    {f.type === 'textarea' ? (
                      <textarea
                        rows={3}
                        value={val}
                        disabled={isSubmitting}
                        onChange={(e) => handleFieldChange(f.id, e.target.value, 'textarea')}
                        placeholder={f.placeholder || 'Enter your response...'}
                        className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none transition-all disabled:opacity-60"
                      />
                    ) : f.type === 'dropdown' ? (
                      <select
                        value={val}
                        disabled={isSubmitting}
                        onChange={(e) => handleFieldChange(f.id, e.target.value)}
                        className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none transition-all font-medium disabled:opacity-60"
                      >
                        <option value="">{f.placeholder || 'Select an option...'}</option>
                        {f.options?.map((opt: string, i: number) => (
                          <option key={i} value={opt}>{opt}</option>
                        ))}
                      </select>
                    ) : f.type === 'radio' ? (
                      <div className="space-y-2 pt-1">
                        {f.options?.map((opt: string, i: number) => (
                          <label key={i} className={`flex items-center gap-2.5 p-2 rounded-xl border border-slate-200/80 hover:bg-slate-50 cursor-pointer text-xs ${isSubmitting ? 'pointer-events-none opacity-60' : ''}`}>
                            <input
                              type="radio"
                              name={f.id}
                              value={opt}
                              disabled={isSubmitting}
                              checked={val === opt}
                              onChange={() => handleFieldChange(f.id, opt)}
                              className="text-blue-600 focus:ring-blue-500"
                            />
                            <span className="font-medium text-slate-700">{opt}</span>
                          </label>
                        ))}
                      </div>
                    ) : f.type === 'file' ? (
                      <label className={`block p-4 border-2 border-dashed border-slate-200 hover:border-blue-400 rounded-xl text-center bg-slate-50 hover:bg-blue-50/40 cursor-pointer transition-all ${isSubmitting ? 'pointer-events-none opacity-60' : ''}`}>
                        <input
                          type="file"
                          disabled={isSubmitting}
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) {
                              handleFieldChange(f.id, file.name);
                            }
                          }}
                        />
                        {val ? (
                          <div className="flex items-center justify-center gap-2 text-xs font-bold text-emerald-600">
                            <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                            <span>Uploaded: {val}</span>
                            <span className="text-[10px] text-slate-400 font-normal underline ml-1">Change file</span>
                          </div>
                        ) : (
                          <div>
                            <Upload className="w-5 h-5 text-blue-500 mx-auto mb-1" />
                            <span className="text-xs text-slate-700 font-semibold block">Click to upload document attachment</span>
                            <span className="text-[10px] text-slate-400">PDF, PNG, JPG or DOC (Max 10MB)</span>
                          </div>
                        )}
                      </label>
                    ) : isPhone ? (
                      /* Dedicated 10-Digit Mobile Phone Input */
                      <div className="space-y-1">
                        <div className="relative flex items-center">
                          <div className="absolute left-3.5 flex items-center gap-1.5 pointer-events-none text-slate-500 text-xs font-bold border-r border-slate-200 pr-2">
                            <span>🇮🇳</span>
                            <span>+91</span>
                          </div>
                          <input
                            type="tel"
                            inputMode="numeric"
                            maxLength={10}
                            disabled={isSubmitting}
                            value={val}
                            onChange={(e) => handleFieldChange(f.id, e.target.value, 'phone')}
                            placeholder="Enter 10-digit mobile number"
                            className={`w-full pl-20 pr-4 py-2.5 bg-slate-50 border ${
                              val.length === 10 && phoneCheck.isValid
                                ? 'border-emerald-400 focus:ring-emerald-500 bg-emerald-50/10' 
                                : val.length === 10 && !phoneCheck.isValid
                                  ? 'border-rose-400 focus:ring-rose-500 bg-rose-50/20 text-rose-800'
                                  : val.length > 0 && val.length < 10 
                                    ? 'border-amber-300 focus:ring-amber-500'
                                    : 'border-slate-200 focus:ring-blue-600'
                            } rounded-xl text-xs text-slate-800 focus:bg-white focus:ring-2 focus:outline-none transition-all font-mono font-medium tracking-wide disabled:opacity-60`}
                          />
                        </div>
                        {val.length === 10 && !phoneCheck.isValid && (
                          <p className="text-[11px] text-rose-600 font-medium pl-1">
                            ⚠️ Indian mobile numbers must start with <strong>6, 7, 8, or 9</strong>.
                          </p>
                        )}
                      </div>
                    ) : isEmail ? (
                      /* Dedicated Email Input */
                      <div className="space-y-1">
                        <input
                          type="email"
                          disabled={isSubmitting}
                          value={val}
                          onChange={(e) => handleFieldChange(f.id, e.target.value, 'email')}
                          placeholder={f.placeholder || 'e.g. participant@gmail.com'}
                          className={`w-full px-3.5 py-2.5 bg-slate-50 border ${
                            val.length > 0 && emailCheck.isValid 
                              ? 'border-emerald-400 focus:ring-emerald-500 bg-emerald-50/10' 
                              : val.length > 0 && !emailCheck.isValid
                                ? 'border-rose-400 focus:ring-rose-500 bg-rose-50/20 text-rose-900'
                                : 'border-slate-200 focus:ring-blue-600'
                          } rounded-xl text-xs text-slate-800 focus:bg-white focus:ring-2 focus:outline-none transition-all font-medium disabled:opacity-60`}
                        />

                        {/* Clickable suggestion auto-fix button if typo detected */}
                        {val.length > 0 && !emailCheck.isValid && emailCheck.suggestion && !isSubmitting && (
                          <button
                            type="button"
                            onClick={() => handleApplyEmailSuggestion(f.id, val, emailCheck.suggestion!)}
                            className="text-[11px] text-indigo-600 hover:text-indigo-800 font-bold flex items-center gap-1 pl-1 cursor-pointer underline"
                          >
                            <span>Fix to:</span>
                            <span className="bg-indigo-50 px-1.5 py-0.5 rounded border border-indigo-200">
                              {val.split('@')[0]}{getSuggestedDomain(emailCheck.suggestion)}
                            </span>
                          </button>
                        )}
                      </div>
                    ) : (
                      <input
                        type={f.type === 'number' ? 'number' : 'text'}
                        disabled={isSubmitting}
                        value={val}
                        onChange={(e) => handleFieldChange(f.id, e.target.value, f.type || 'text')}
                        placeholder={f.placeholder || `Enter ${f.label.toLowerCase()}`}
                        className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none transition-all font-medium disabled:opacity-60"
                      />
                    )}
                  </div>
                );
              })}
            </fieldset>

            {/* Submit CTA */}
            <button
              type="submit"
              disabled={isSubmitting}
              style={{
                backgroundColor: isSubmitting ? '#94A3B8' : (theme.colors.button || '#FF7A00'),
                color: theme.colors.buttonText || '#FFFFFF',
                pointerEvents: isSubmitting ? 'none' : 'auto',
              }}
              className={`w-full py-3.5 px-6 rounded-xl font-bold text-sm shadow-lg transition-all flex items-center justify-center gap-2 mt-4 select-none ${
                isSubmitting ? 'cursor-not-allowed opacity-75 pointer-events-none' : 'hover:brightness-110 active:scale-98 cursor-pointer'
              }`}
            >
              {isSubmitting ? (
                <>
                  <div className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin shrink-0" />
                  <span>Securing Registration Pass... Please Wait</span>
                </>
              ) : (
                <>
                  <span>Submit Registration</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>

            <div className="text-center pt-3">
              <span className="text-[11px] font-medium text-slate-400">
                Powered by <span className="font-semibold text-slate-600">ACADENO Technologies</span> • EventLink Platform
              </span>
            </div>

          </form>
        </div>

      </div>
    </div>
  );
};
