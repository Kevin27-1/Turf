import React, { useState, useEffect, useRef, lazy, Suspense } from 'react';
import { getFirebaseAuth, signInWithGoogle } from './firebase.js';
import NotFound from './NotFound.jsx';

const BounceCards = lazy(() => import('./BounceCards.jsx'));
const Dock = lazy(() => import('./Dock.jsx'));
import { 
  Calendar, 
  Clock, 
  CheckCircle, 
  User, 
  Phone, 
  MapPin, 
  ChevronRight, 
  ArrowLeft, 
  ArrowDown, 
  Loader2, 
  AlertTriangle, 
  Sparkles,
  History,
  Trash2,
  Settings,
  HelpCircle,
  XCircle,
  Share2,
  Star,
  MessageSquare,
  Lock,
  Mail,
  X,
  ChevronLeft,
  Eye,
  EyeOff,
  Search
} from 'lucide-react';

// Format date to local YYYY-MM-DD string
const toLocalDateString = (date) => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

// Format time from 24h (HH:MM or HH:MM:SS) to 12h (hh:mm AM/PM)
const formatTime12h = (timeStr) => {
  if (!timeStr) return '';
  const parts = timeStr.split(':');
  const hour = parseInt(parts[0], 10);
  const min = parts[1] || '00';
  const ampm = (hour >= 12 && hour < 24) ? 'PM' : 'AM';
  const hour12 = hour % 12 || 12;
  const hourFormatted = String(hour12).padStart(2, '0');
  return `${hourFormatted}:${min} ${ampm}`;
};

// Format date from YYYY-MM-DD to a user-friendly short string (e.g. "Mon, Jul 17")
const formatDateDisplayShort = (dateStr) => {
  if (!dateStr) return '';
  const parts = dateStr.split('-');
  const year = parseInt(parts[0], 10);
  const month = parseInt(parts[1], 10) - 1;
  const day = parseInt(parts[2], 10);
  const d = new Date(year, month, day, 12, 0, 0); // midday local date prevents UTC midnight off-by-one shifts
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    weekday: 'short'
  });
};

// Format date from YYYY-MM-DD to a user-friendly long string (e.g. "Monday, July 17, 2026")
const formatDateDisplayLong = (dateStr) => {
  if (!dateStr) return '';
  const parts = dateStr.split('-');
  const year = parseInt(parts[0], 10);
  const month = parseInt(parts[1], 10) - 1;
  const day = parseInt(parts[2], 10);
  const d = new Date(year, month, day, 12, 0, 0); // midday local date prevents UTC midnight off-by-one shifts
  return d.toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  });
};

export default function App() {
  const getInitialTab = () => {
    try {
      const path = window.location.pathname.toLowerCase().replace(/\/$/, '');
      if (path === '/contact' || path === '/contact-us') return 'contact';
      if (path === '/book') return 'book';
      if (path === '/passes') return 'passes';
      if (path === '/profile') return 'profile';
      const urlParams = new URLSearchParams(window.location.search);
      const tabParam = urlParams.get('tab');
      if (tabParam && ['home', 'book', 'passes', 'profile', 'contact'].includes(tabParam)) {
        return tabParam;
      }
    } catch (_) {}
    return 'home';
  };

  const [currentTab, setCurrentTab] = useState(getInitialTab); // 'home', 'book', 'passes', 'profile', 'contact'
  const [profileSub, setProfileSub] = useState(null); // null, 'edit', 'faq', 'settings', 'help', 'cancel-board', 'invite', 'rate'
  const [publicSettings, setPublicSettings] = useState({
    turf_name: 'GOLDEN ARM',
    sport_types_offered: ['Football', 'Cricket'],
    operating_hours_start: '00:00',
    operating_hours_end: '24:00'
  });

  const is24Hours = (publicSettings.operating_hours_start === '00:00') && 
    (publicSettings.operating_hours_end === '24:00' || publicSettings.operating_hours_end === '00:00' || publicSettings.operating_hours_end === '23:59');

  const [reviewsData, setReviewsData] = useState(null);

  useEffect(() => {
    fetch('/api/settings/public')
      .then(res => res.json())
      .then(data => {
        if (data && data.turf_name) {
          setPublicSettings(data);
        }
      })
      .catch(err => console.error('Failed to load public settings:', err));

    fetch('/api/reviews')
      .then(res => res.json())
      .then(data => setReviewsData(data))
      .catch(err => console.error('Failed to load reviews:', err));
  }, []);

  // Listen for browser navigation (back/forward)
  useEffect(() => {
    const handlePopState = () => {
      const path = window.location.pathname.toLowerCase().replace(/\/$/, '');
      if (path === '/contact' || path === '/contact-us') {
        setCurrentTab('contact');
      } else if (path === '/book') {
        setCurrentTab('book');
      } else if (path === '/passes') {
        setCurrentTab('passes');
      } else if (path === '/profile') {
        setCurrentTab('profile');
      } else if (path === '' || path === '/home') {
        setCurrentTab('home');
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Sync document title with current tab
  useEffect(() => {
    if (currentTab === 'contact') {
      document.title = 'Contact Us | Golden Arm Sports Turf Alakode';
    } else if (currentTab === 'book') {
      document.title = 'Book Turf Slot | Golden Arm Sports Turf Alakode';
    } else {
      document.title = 'Golden Arm | Sports Turf Booking in Alakode';
    }
  }, [currentTab]);

  // Customer Auth State
  const [user, setUser] = useState(null); // Contains { id, name, phone }
  const [authLoading, setAuthLoading] = useState(true);
  const [authMode, setAuthMode] = useState('login'); // 'login' | 'signup' | 'forgot' | 'google_phone'
  const [signupStep, setSignupStep] = useState('details'); // 'details' | 'otp'
  const [forgotStep, setForgotStep] = useState('phone'); // 'phone' | 'otp' | 'reset'
  const [googleStep, setGoogleStep] = useState('phone'); // 'phone' | 'otp'
  const [googleAuthData, setGoogleAuthData] = useState(null); // { idToken, googleUser }
  
  // Auth Form Fields
  const [authName, setAuthName] = useState('');
  const [authPhone, setAuthPhone] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authConfirmPassword, setAuthConfirmPassword] = useState('');
  const [authNewPassword, setAuthNewPassword] = useState('');
  const [authOtpCode, setAuthOtpCode] = useState('');
  
  // Show / Hide Password Toggles
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);

  const [authFormLoading, setAuthFormLoading] = useState(false);
  const [authFormError, setAuthFormError] = useState('');
  const [authFormSuccess, setAuthFormSuccess] = useState('');
  const [confirmationResult, setConfirmationResult] = useState(null);
  const [verifiedFirebaseToken, setVerifiedFirebaseToken] = useState(null);
  
  const [dates, setDates] = useState([]);
  const [selectedDate, setSelectedDate] = useState('');
  const [slots, setSlots] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [seeding, setSeeding] = useState(false);
  
  // Booking Form State
  const [selectedSlot, setSelectedSlot] = useState(null);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [bookingLoading, setBookingLoading] = useState(false);
  const [bookingError, setBookingError] = useState('');
  
  // Confirmed details
  const [confirmedBooking, setConfirmedBooking] = useState(null);
  const [holdData, setHoldData] = useState(null); // { orderId, bookingId, totalAmount, advanceAmount, balanceAmount, heldUntil }
  const [holdTimeLeft, setHoldTimeLeft] = useState(0);

  // Local Storage Bookings & Profile list
  const [myBookings, setMyBookings] = useState([]);
  const [profile, setProfile] = useState({ name: '', email: '', phone: '' });
  const [showPaymentNoticeModal, setShowPaymentNoticeModal] = useState(false);

  // Temp profile edit state
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');

  // Missing Payment Recovery State
  const [recoverOrderId, setRecoverOrderId] = useState('');
  const [recoveringOrder, setRecoveringOrder] = useState(false);
  const [recoverOrderMsg, setRecoverOrderMsg] = useState({ type: '', text: '' });
  const [showRecoverBox, setShowRecoverBox] = useState(false);

  // Support Form State
  const [supportMessage, setSupportMessage] = useState('');
  const [supportSuccess, setSupportSuccess] = useState('');

  // App Settings State
  const [settingsSMS, setSettingsSMS] = useState(true);
  const [settingsWA, setSettingsWA] = useState(true);
  const [settingsLang, setSettingsLang] = useState('english');

  // FAQ Accordion open states
  const [openFaqIdx, setOpenFaqIdx] = useState(null);

  // Clipboard Copied notification state
  const [inviteCopied, setInviteCopied] = useState(false);

  // Rate Us feedback state
  const [ratingVal, setRatingVal] = useState(5);
  const [ratingFeedback, setRatingFeedback] = useState('');
  const [ratingSubmitted, setRatingSubmitted] = useState(false);


  // INTERACTIVE HOME STATES
  const [liveTeaserText, setLiveTeaserText] = useState('Checking today\'s schedule...');
  const [liveTeaserSlotId, setLiveTeaserSlotId] = useState(null);
  const [showStickyCTA, setShowStickyCTA] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState(0);
  const [activePolicyModal, setActivePolicyModal] = useState(null); // null | 'about' | 'contact' | 'terms' | 'privacy' | 'cancellation'
  const hasVerifiedRedirectRef = useRef(false);
  const slotsContainerRef = useRef(null);
  const lastAutoScrolledDateRef = useRef(null);
  const [highlightedSlotTime, setHighlightedSlotTime] = useState(null);
  const [isHoldingNextDay, setIsHoldingNextDay] = useState(false);
  const [holdSecondsLeft, setHoldSecondsLeft] = useState(2);
  const isTransitioningDateRef = useRef(false);
  const isAutoScrollingRef = useRef(false);
  const userInteractedScrollRef = useRef(false);
  const touchStartYRef = useRef(0);
  const bottomScrollTimerRef = useRef(null);
  const holdIntervalRef = useRef(null);

  const galleryImages = [
    { src: '/turf_real_day.webp', caption: 'Golden Arm Turf Pitch View (Day)' },
    { src: '/turf_real_night.webp', caption: 'Playing at Night Under Lights' },
    { src: '/turf_grass.webp', caption: 'PREMIUM SYNTHETIC TURF' }
  ];

  const todayIST = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const currentTimeIST = new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour12: false }).slice(0, 5);
  const todayStr = todayIST;

  // Restore session from localStorage on Mount
  useEffect(() => {
    const initializeAuth = async () => {
      const token = localStorage.getItem('jwt_token');
      const savedUser = localStorage.getItem('user_profile');

      if (token && savedUser) {
        try {
          const parsedUser = JSON.parse(savedUser);
          setUser(parsedUser);
          setProfile({
            name: parsedUser.name,
            email: '',
            phone: parsedUser.phone
          });

          // Load user bookings from server
          await fetchBookings();
        } catch (err) {
          console.error("Failed to restore session:", err);
          handleSignOut();
        }
      } else {
        setMyBookings([]);
        setProfile({ name: 'Guest Player', email: '', phone: '' });
      }
      setAuthLoading(false);
    };

    initializeAuth();
  }, []);

  // Generate dates on Mount (Strict IST alignment)
  useEffect(() => {
    const istTodayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    const [y, m, d] = istTodayStr.split('-').map(Number);
    const baseDate = new Date(y, m - 1, d, 12, 0, 0);
    const list = [];
    for (let i = 0; i < 7; i++) {
      const nextDate = new Date(baseDate);
      nextDate.setDate(baseDate.getDate() + i);
      list.push(nextDate);
    }
    setDates(list);
    if (list.length > 0) {
      setSelectedDate(toLocalDateString(list[0]));
    }
  }, []);

  // Show payment & receipt notice popup when opening booking selection tab (only if not already confirmed)
  useEffect(() => {
    if (currentTab === 'book' && !confirmedBooking) {
      setShowPaymentNoticeModal(true);
    }
  }, [currentTab, confirmedBooking]);

  // Handle return from payment gateway (Cashfree redirect with ?order_id=...)
  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const urlOrderId = urlParams.get('order_id');
    if (urlOrderId && !hasVerifiedRedirectRef.current) {
      hasVerifiedRedirectRef.current = true;
      const verifyFromRedirect = async () => {
        const token = localStorage.getItem('jwt_token');
        setBookingLoading(true);
        setBookingError('');
        setShowPaymentNoticeModal(false);
        let lastError = '';
        // Resilient retry polling: 5 attempts with 2-second delay to handle bank confirmation delays
        for (let attempt = 1; attempt <= 5; attempt++) {
          try {
            const verifyRes = await fetch('/api/bookings/verify', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                ...(token ? { 'Authorization': `Bearer ${token}` } : {})
              },
              body: JSON.stringify({ order_id: urlOrderId })
            });
            const verifyData = await verifyRes.json();
            if (verifyRes.ok && verifyData && verifyData.success && verifyData.booking) {
              setConfirmedBooking(verifyData.booking);
              setShowPaymentNoticeModal(false);
              setSelectedSlot(null);
              setHoldData(null);
              setCurrentTab('book');
              if (verifyData.booking.slot?.date) {
                setSelectedDate(verifyData.booking.slot.date);
              }
              await fetchBookings();
              if (selectedDate || verifyData.booking.slot?.date) {
                fetchSlots(verifyData.booking.slot?.date || selectedDate, true);
              }
              lastError = '';
              break;
            } else {
              lastError = verifyData?.error || 'Payment verification pending.';
            }
            if (verifyData?.error && !verifyData.error.includes('PENDING') && !verifyData.error.includes('ACTIVE') && !verifyData.error.includes('not completed')) {
              if (verifyRes.status === 404 || verifyRes.status === 403 || verifyRes.status === 409) {
                break;
              }
            }
          } catch (e) {
            console.error(`Auto-verify redirect attempt ${attempt} failed:`, e);
            lastError = e.message;
          }
          if (attempt < 5) {
            await new Promise(r => setTimeout(r, 2000));
          }
        }
        setBookingLoading(false);
        if (lastError) {
          setBookingError(lastError);
        }
        // Clean up URL query parameters cleanly
        window.history.replaceState({}, document.title, window.location.pathname);
      };
      verifyFromRedirect();
    }
  }, []);

  // Fetch slots whenever selectedDate changes and tab is 'book'
  useEffect(() => {
    if (selectedDate && currentTab === 'book') {
      fetchSlots(selectedDate);
    }
  }, [selectedDate, currentTab]);

  // Auto-scroll expired slots up so available slots land directly in view
  useEffect(() => {
    if (currentTab !== 'book') {
      lastAutoScrolledDateRef.current = null;
      return;
    }

    if (loading || !slots || slots.length === 0) return;

    // Prevent repeated re-scrolling if already aligned for this date
    if (lastAutoScrolledDateRef.current === selectedDate) return;

    // Find the first available upcoming slot, or fallback to first upcoming slot
    const targetSlot = slots.find(s => {
      const sDate = s.date || selectedDate;
      const isPast = sDate < todayIST || (sDate === todayIST && s.start_time <= currentTimeIST);
      const isBooked = s.status === 'booked' || s.status === 'blocked';
      return !isPast && !isBooked && s.status === 'available';
    }) || slots.find(s => {
      const sDate = s.date || selectedDate;
      const isPast = sDate < todayIST || (sDate === todayIST && s.start_time <= currentTimeIST);
      return !isPast;
    });

    const firstSlot = slots[0];
    const firstSlotDate = firstSlot?.date || selectedDate;
    const hasExpiredSlots = firstSlotDate < todayIST || (firstSlotDate === todayIST && firstSlot?.start_time <= currentTimeIST);

    // If no slots are expired (e.g. tomorrow or future date), reset scroll position to top
    if (!hasExpiredSlots) {
      if (slotsContainerRef.current) {
        slotsContainerRef.current.scrollTo({ top: 0, behavior: 'smooth' });
      }
      lastAutoScrolledDateRef.current = selectedDate;
      return;
    }

    if (!targetSlot) {
      lastAutoScrolledDateRef.current = selectedDate;
      return;
    }

    lastAutoScrolledDateRef.current = selectedDate;

    // Give DOM time to finish render and layout
    let releaseAutoScrollTimer = null;
    const timer = setTimeout(() => {
      const el = document.getElementById(targetSlot.id);
      const container = slotsContainerRef.current;
      if (el && container) {
        const containerRect = container.getBoundingClientRect();
        const elRect = el.getBoundingClientRect();
        // Calculate offset so targetSlot is aligned at the top of the visible container
        const targetScrollTop = elRect.top - containerRect.top + container.scrollTop;

        isAutoScrollingRef.current = true;
        container.scrollTo({
          top: Math.max(0, targetScrollTop - 4),
          behavior: 'smooth'
        });

        releaseAutoScrollTimer = setTimeout(() => {
          isAutoScrollingRef.current = false;
        }, 700);

        // Ensure booking section is cleanly in view on mobile
        if (window.scrollY > 200) {
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      }
    }, 120);

    return () => {
      clearTimeout(timer);
      if (releaseAutoScrollTimer) clearTimeout(releaseAutoScrollTimer);
      isAutoScrollingRef.current = false;
    };
  }, [slots, loading, currentTab, selectedDate, todayIST, currentTimeIST]);

  const cancelNextDayHold = () => {
    if (bottomScrollTimerRef.current) {
      clearTimeout(bottomScrollTimerRef.current);
      bottomScrollTimerRef.current = null;
    }
    if (holdIntervalRef.current) {
      clearInterval(holdIntervalRef.current);
      holdIntervalRef.current = null;
    }
    setIsHoldingNextDay(false);
    setHoldSecondsLeft(2);
  };

  // Smoothly center the active date pill and reset hold state on date/tab change
  useEffect(() => {
    cancelNextDayHold();
    userInteractedScrollRef.current = false;
    if (selectedDate) {
      const pill = document.getElementById(`date-pill-${selectedDate}`);
      if (pill) {
        pill.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
      }
    }
    return () => cancelNextDayHold();
  }, [selectedDate, currentTab]);

  // Navigate to Next Day and align directly to the 12-1 AM slot
  const goToNextDay = () => {
    if (isTransitioningDateRef.current) return;
    cancelNextDayHold();
    const currentIndex = dates.findIndex(d => toLocalDateString(d) === selectedDate);
    if (currentIndex >= 0 && currentIndex < dates.length - 1) {
      const nextDateObj = dates[currentIndex + 1];
      const nextDateStr = toLocalDateString(nextDateObj);
      isTransitioningDateRef.current = true;
      userInteractedScrollRef.current = false;

      // Reset scroll position to top
      if (slotsContainerRef.current) {
        slotsContainerRef.current.scrollTo({ top: 0, behavior: 'instant' });
      }

      setSelectedDate(nextDateStr);
      setHighlightedSlotTime('00:00');

      setTimeout(() => {
        setHighlightedSlotTime(null);
      }, 2500);

      setTimeout(() => {
        isTransitioningDateRef.current = false;
      }, 800);
    }
  };

  const startNextDayHold = () => {
    if (isTransitioningDateRef.current || bottomScrollTimerRef.current || selectedSlot) return;
    const currentIndex = dates.findIndex(d => toLocalDateString(d) === selectedDate);
    if (currentIndex < 0 || currentIndex >= dates.length - 1) return;

    setIsHoldingNextDay(true);
    setHoldSecondsLeft(2);

    const startedAt = Date.now();
    holdIntervalRef.current = setInterval(() => {
      const elapsed = Date.now() - startedAt;
      const remaining = Math.max(1, Math.ceil((2000 - elapsed) / 1000));
      setHoldSecondsLeft(remaining);
    }, 200);

    bottomScrollTimerRef.current = setTimeout(() => {
      goToNextDay();
    }, 2000);
  };

  const checkScrollPositionForHold = (container) => {
    if (!container || isTransitioningDateRef.current || isAutoScrollingRef.current) return;
    const isScrollable = container.scrollHeight > container.clientHeight + 20;
    if (!isScrollable) return;

    const distanceFromBottom = container.scrollHeight - container.scrollTop - container.clientHeight;
    if (distanceFromBottom <= 10) {
      if (userInteractedScrollRef.current) {
        startNextDayHold();
      }
    } else if (bottomScrollTimerRef.current) {
      cancelNextDayHold();
    }
  };

  const handleSlotsWheel = (e) => {
    if (isTransitioningDateRef.current) return;
    const container = slotsContainerRef.current;
    if (!container) return;
    isAutoScrollingRef.current = false;

    if (e.deltaY > 0) {
      userInteractedScrollRef.current = true;
      const distanceFromBottom = container.scrollHeight - container.scrollTop - container.clientHeight;
      if (distanceFromBottom <= 18 && container.scrollHeight > container.clientHeight + 20) {
        startNextDayHold();
      }
    } else if (e.deltaY < 0) {
      cancelNextDayHold();
    }
  };

  const handleSlotsTouchStart = (e) => {
    touchStartYRef.current = e.touches[0].clientY;
    isAutoScrollingRef.current = false;
  };

  const handleSlotsTouchMove = (e) => {
    if (isTransitioningDateRef.current) return;
    const container = slotsContainerRef.current;
    if (!container) return;
    isAutoScrollingRef.current = false;

    const currentY = e.touches[0].clientY;
    const deltaY = touchStartYRef.current - currentY; // positive when swiping up (scrolling down)

    if (deltaY > 15) {
      userInteractedScrollRef.current = true;
      const distanceFromBottom = container.scrollHeight - container.scrollTop - container.clientHeight;
      if (distanceFromBottom <= 18 && container.scrollHeight > container.clientHeight + 20) {
        startNextDayHold();
      }
    } else if (deltaY < -15) {
      cancelNextDayHold();
    }
  };

  const handleSlotsPointerDown = (e) => {
    if (e.target === e.currentTarget) {
      isAutoScrollingRef.current = false;
      userInteractedScrollRef.current = true;
    }
  };

  const handleSlotsKeyDown = (e) => {
    if (['ArrowDown', 'PageDown', 'End', ' '].includes(e.key)) {
      isAutoScrollingRef.current = false;
      userInteractedScrollRef.current = true;
    } else if (['ArrowUp', 'PageUp', 'Home'].includes(e.key)) {
      cancelNextDayHold();
    }
  };

  const handleSlotsScroll = (e) => {
    checkScrollPositionForHold(e.currentTarget);
  };

  // Fetch Today's Live Availability Teaser whenever Home tab is active
  useEffect(() => {
    if (currentTab === 'home') {
      fetchLiveTeaser();
    }
  }, [currentTab]);

  // Scroll-triggered reveal for home page sections
  useEffect(() => {
    if (currentTab !== 'home') return;

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach(entry => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            observer.unobserve(entry.target); // animate once, then stop watching
          }
        });
      },
      { threshold: 0.1, rootMargin: '0px 0px -40px 0px' }
    );

    // Small timeout lets React finish painting the home DOM before we query
    const timer = setTimeout(() => {
      document.querySelectorAll('.scroll-reveal').forEach(el => observer.observe(el));
    }, 60);

    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  }, [currentTab, reviewsData]);

  // Reservation Hold Timer countdown
  useEffect(() => {
    if (!holdData || !holdData.heldUntil) return;
    
    const updateTimer = () => {
      const heldUntilTime = new Date(holdData.heldUntil).getTime();
      const now = Date.now();
      const rawDiff = Math.floor((heldUntilTime - now) / 1000);
      
      if (rawDiff <= 0) {
        setHoldTimeLeft(0);
        setSelectedSlot(null);
        setHoldData(null);
        setBookingError('');
        setBookingLoading(false);
        if (selectedDate) {
          fetchSlots(selectedDate, true);
        }
        return;
      }
      
      setHoldTimeLeft(rawDiff);
    };
    
    updateTimer();
    const interval = setInterval(updateTimer, 1000);
    return () => clearInterval(interval);
  }, [holdData, selectedDate, currentTab]);

  // Scroll Listener for Sticky Bottom CTA
  useEffect(() => {
    const handleScroll = () => {
      if (currentTab === 'home' && window.scrollY > 380) {
        setShowStickyCTA(true);
      } else {
        setShowStickyCTA(false);
      }
    };
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, [currentTab]);

  // Handle keyboard events in Lightbox modal
  useEffect(() => {
    if (!lightboxOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setLightboxOpen(false);
      if (e.key === 'ArrowRight') handleLightboxNext();
      if (e.key === 'ArrowLeft') handleLightboxPrev();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [lightboxOpen, lightboxIndex]);

  const fetchSlots = async (dateStr, silent = false) => {
    if (!silent) setLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/slots?date=${dateStr}`);
      if (!res.ok) {
        throw new Error('Failed to load slots');
      }
      const data = await res.json();
      setSlots(data);
    } catch (err) {
      console.error(err);
      if (!silent) {
        setError('Could not connect to server. Please ensure the backend is running.');
      }
    } finally {
      if (!silent) setLoading(false);
    }
  };

  const fetchBookings = async () => {
    const token = localStorage.getItem('jwt_token');
    if (!token) return;
    try {
      const res = await fetch('/api/bookings', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        // Strictly filter to passes where advance has actually been paid (> 0) and not pending
        const validBookings = (Array.isArray(data) ? data : []).filter(
          b => Number(b.advance_paid_amount || 0) > 0 && b.booking_status !== 'pending'
        );
        setMyBookings(validBookings);
      } else if (res.status === 401) {
        handleSignOut();
      }
    } catch (err) {
      console.error("Failed to fetch bookings:", err);
    }
  };

  const formatDeadlineDisplay = (isoString) => {
    if (!isoString) return '';
    const dateObj = new Date(isoString);
    const today = new Date();
    const tomorrow = new Date();
    tomorrow.setDate(today.getDate() + 1);

    const isToday = dateObj.toDateString() === today.toDateString();
    const isTomorrow = dateObj.toDateString() === tomorrow.toDateString();

    const timeStr = dateObj.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });

    if (isToday) {
      return `${timeStr} today`;
    } else if (isTomorrow) {
      return `${timeStr} tomorrow`;
    } else {
      const dateStr = dateObj.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      return `${dateStr} at ${timeStr}`;
    }
  };


  const fetchLiveTeaser = async () => {
    try {
      const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
      const currentTimeIST = new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour12: false }).slice(0, 5);
      const res = await fetch(`/api/slots?date=${todayStr}`);
      if (!res.ok) throw new Error();
      const data = await res.json();

      // Filter slots starting in the future that are available
      const futureAvailable = (Array.isArray(data) ? data : []).filter(s => {
        return s.status === 'available' && s.start_time > currentTimeIST;
      });

      if (futureAvailable.length > 0) {
        const nextSlot = futureAvailable[0];
        setLiveTeaserText(`Next available slot: ${formatTime12h(nextSlot.start_time)} today`);
        setLiveTeaserSlotId(nextSlot.id);
      } else {
        setLiveTeaserText('All remaining slots for today are booked or passed. Reserve tomorrow!');
        setLiveTeaserSlotId(null);
      }
    } catch (err) {
      console.error('Teaser fetch failed:', err);
      setLiveTeaserText('Book your slot online now!');
      setLiveTeaserSlotId(null);
    }
  };

  const handleQuickSeed = async () => {
    setSeeding(true);
    setError('');
    try {
      const res = await fetch('/api/seed', { method: 'POST' });
      if (!res.ok) throw new Error('Seeding failed');
      await res.json();
      if (selectedDate) {
        await fetchSlots(selectedDate);
      }
      fetchLiveTeaser();
    } catch (err) {
      console.error(err);
      setError('Failed to seed slots. Please check backend connection.');
    } finally {
      setSeeding(false);
    }
  };

  const loadCashfreeScript = () => {
    return new Promise((resolve) => {
      if (window.Cashfree) {
        resolve(true);
        return;
      }
      const script = document.createElement('script');
      script.src = 'https://sdk.cashfree.com/js/v3/cashfree.js';
      script.async = true;
      script.onload = () => resolve(true);
      script.onerror = () => resolve(false);
      document.body.appendChild(script);
    });
  };

  const handleOpenBooking = async (slot) => {
    cancelNextDayHold();
    if (slot.status === 'booked' || slot.status === 'blocked') return;
    
    // Prevent holding or paying for past slots
    const todayIST = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    const currentTimeIST = new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour12: false }).slice(0, 5);
    const slotDate = slot.date || selectedDate;
    if (slotDate < todayIST || (slotDate === todayIST && slot.start_time <= currentTimeIST)) {
      setError('This time slot has already passed and cannot be booked.');
      return;
    }

    if (!user) {
      setError('Please log in from the Profile tab to book a slot.');
      setCurrentTab('profile');
      return;
    }
    setSelectedSlot(slot);
    setShowPaymentNoticeModal(true);
    setBookingLoading(true);
    setBookingError('');
    setHoldData(null);

    try {
      const token = localStorage.getItem('jwt_token');
      if (!token) throw new Error('Please log in to book a slot.');

      // Mobile UA regex
      const isMobileUA = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
      // Mouse pointer check (desktop browsers have 'fine' pointer, mobile/tablets have 'coarse' or 'none')
      const isCoarsePointer = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;

      const deviceType = isMobileUA || isCoarsePointer ? 'mobile' : 'desktop';

      const res = await fetch('/api/bookings/hold', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ slot_id: slot.id, device_type: deviceType, origin: window.location.origin })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to reserve the slot.');
      }

      setHoldData({
        orderId: data.order_id,
        paymentSessionId: data.payment_session_id,
        cfEnvironment: data.cf_environment || 'sandbox',
        bookingId: data.booking_id,
        totalAmount: data.total_amount,
        advanceAmount: data.advance_amount,
        balanceAmount: data.balance_amount,
        advancePct: data.advance_pct,
        heldUntil: new Date(data.held_until)
      });
    } catch (err) {
      console.error(err);
      setBookingError(err.message || 'Could not place reservation hold on slot.');
    } finally {
      setBookingLoading(false);
    }
  };

  const handleCloseBooking = () => {
    setShowPaymentNoticeModal(false);
    setSelectedSlot(null);
    setHoldData(null);
    setBookingError('');
    setBookingLoading(false);
    // Refresh slots board silently when closing modal so the user gets up to date status
    if (selectedDate) {
      fetchSlots(selectedDate, true);
    }
  };

  const handleBookingSubmit = async (e) => {
    if (e) e.preventDefault();
    if (!holdData || !holdData.paymentSessionId) return;

    if (holdTimeLeft <= 0) {
      handleCloseBooking();
      return;
    }

    setBookingLoading(true);
    setBookingError('');

    try {
      const token = localStorage.getItem('jwt_token');
      if (!token) throw new Error('Authentication required.');

      // 1. Load Cashfree Web SDK v3
      const isScriptLoaded = await loadCashfreeScript();
      if (!isScriptLoaded || !window.Cashfree) {
        throw new Error('Cashfree Payment Gateway SDK failed to load. Please check your internet connection.');
      }

      // 2. Initialize Cashfree instance
      const cashfree = window.Cashfree({
        mode: holdData.cfEnvironment === 'production' ? 'production' : 'sandbox'
      });

      // 3. Trigger Cashfree Checkout
      // On mobile devices, non-GPay UPI apps (PhonePe, Paytm, Cred, BHIM) require native app switching
      // which kills/suspends in-page modal iframes. Using '_self' navigates seamlessly and returns to ?order_id=...
      const isMobileDevice = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) || window.innerWidth < 768;
      const result = await cashfree.checkout({
        paymentSessionId: holdData.paymentSessionId,
        redirectTarget: isMobileDevice ? '_self' : '_modal'
      });

      if (result && result.error) {
        console.warn('[CASHFREE CHECKOUT DISMISS/ERROR]:', result.error);
        // Note: Do not immediately fail. When users pay via UPI (GPay/PhonePe), returning to
        // the browser often triggers a modal dismiss event even though payment succeeded.
        // We always query the backend to double-check Cashfree order status!
      }

      // 4. Verify payment with backend (polling up to 5 times to account for bank confirmation latency)
      setBookingLoading(true);
      setBookingError('');
      setShowPaymentNoticeModal(false);

      let verifiedSuccessfully = false;
      let lastErrMsg = '';

      for (let attempt = 1; attempt <= 5; attempt++) {
        try {
          const verifyRes = await fetch('/api/bookings/verify', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({
              order_id: holdData.orderId
            })
          });

          const verifyData = await verifyRes.json();
          if (verifyRes.ok && verifyData && verifyData.success && verifyData.booking) {
            verifiedSuccessfully = true;
            // 5. Update state on successful confirmation and redirect to Booking section
            const updatedBookings = [verifyData.booking, ...myBookings];
            setMyBookings(updatedBookings);
            setConfirmedBooking(verifyData.booking);
            setShowPaymentNoticeModal(false);
            setCurrentTab('book'); // Redirect directly to the booking section!
            setProfileSub(null);
            
            // Clean up modal states but keep confirmedBooking
            setSelectedSlot(null);
            setHoldData(null);
            setBookingLoading(false);

            // Refresh slots and bookings in background
            await fetchBookings();
            if (selectedDate) {
              fetchSlots(selectedDate, true);
            }
            break;
          } else {
            lastErrMsg = verifyData?.error || 'Payment verification pending.';
            if (verifyData?.error && !verifyData.error.includes('PENDING') && !verifyData.error.includes('ACTIVE') && !verifyData.error.includes('not completed')) {
              if (verifyRes.status === 404 || verifyRes.status === 403 || verifyRes.status === 409) {
                break;
              }
            }
          }
        } catch (e) {
          lastErrMsg = e.message;
        }

        if (attempt < 5) {
          await new Promise(r => setTimeout(r, 2000));
        }
      }

      if (!verifiedSuccessfully) {
        if (result && result.error && (result.error.code === 'PAYMENT_CANCELLED' || result.error.message?.includes('closed'))) {
          setBookingError('');
        } else {
          setBookingError(lastErrMsg || 'Payment could not be verified yet. If money was deducted, your booking will be confirmed automatically via webhook.');
        }
        setBookingLoading(false);
      }

    } catch (err) {
      console.error(err);
      setBookingError(err.message || 'An error occurred during booking process.');
      setBookingLoading(false);
    }
  };

  // Missing Payment Recovery Handler
  const handleRecoverOrder = async (e) => {
    if (e) e.preventDefault();
    const cleanId = recoverOrderId.trim();
    if (!cleanId) {
      setRecoverOrderMsg({ type: 'error', text: 'Please enter your Order ID (found in SMS or UPI statement).' });
      return;
    }
    setRecoveringOrder(true);
    setRecoverOrderMsg({ type: '', text: '' });
    try {
      const token = localStorage.getItem('jwt_token');
      const res = await fetch('/api/bookings/verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'Authorization': `Bearer ${token}` } : {})
        },
        body: JSON.stringify({ order_id: cleanId })
      });
      const data = await res.json();
      if (res.ok && data.success && data.booking) {
        setConfirmedBooking(data.booking);
        setRecoverOrderId('');
        setRecoverOrderMsg({ type: 'success', text: 'Booking confirmed! Receipt loaded.' });
        await fetchBookings();
        setCurrentTab('passes');
      } else {
        setRecoverOrderMsg({ type: 'error', text: data.error || 'Could not verify payment for this Order ID.' });
      }
    } catch (err) {
      setRecoverOrderMsg({ type: 'error', text: err.message || 'Network connection failed.' });
    } finally {
      setRecoveringOrder(false);
    }
  };

  // Profile Edit Submission
  const handleProfileSave = async (e) => {
    e.preventDefault();
    if (!editName.trim()) return;
    try {
      if (user) {
        await updateProfile(auth.currentUser, { displayName: editName });
      }
      const updated = { ...profile, name: editName, email: editEmail };
      setProfile(updated);
      setProfileSub(null);
    } catch (err) {
      console.error(err);
    }
  };

  const handleOpenProfileEdit = () => {
    setEditName(profile.name);
    setEditEmail(profile.email);
    setProfileSub('edit');
  };

  // Support message submission mock
  const handleSupportSubmit = (e) => {
    e.preventDefault();
    if (!supportMessage.trim()) return;
    setSupportSuccess('Support ticket created. We will message you on WhatsApp shortly!');
    setSupportMessage('');
    setTimeout(() => setSupportSuccess(''), 5000);
  };

  // Rate Us submission mock
  const handleRatingSubmit = (e) => {
    e.preventDefault();
    setRatingSubmitted(true);
    setTimeout(() => {
      setRatingSubmitted(false);
      setProfileSub(null);
      setRatingFeedback('');
    }, 3000);
  };

  // Invite clipboard copy mock
  const handleInviteCopy = () => {
    navigator.clipboard.writeText("Hey! Play at Golden Arm Turf. Book slots here: http://localhost:5173/");
    setInviteCopied(true);
    setTimeout(() => setInviteCopied(false), 2000);
  };



  const formatFirebaseAuthError = (err) => {
    if (!err) return 'An unexpected error occurred. Please try again.';
    if (err.code === 'auth/quota-exceeded') {
      return 'SMS verification service is temporarily busy. Please try again in a few moments, or sign in using Google.';
    }
    if (err.code === 'auth/too-many-requests') {
      return 'Too many OTP requests from this device or number. Please wait a few minutes before trying again.';
    }
    if (err.code === 'auth/operation-not-allowed') {
      return 'Phone auth is disabled. Enable it in your Firebase console under Authentication > Sign-in method.';
    }
    if (err.code === 'auth/invalid-phone-number') {
      return 'Invalid phone number format. Please enter a valid 10-digit number.';
    }
    if (err.code === 'auth/captcha-check-failed') {
      return 'reCAPTCHA verification failed. Please refresh the page and try again.';
    }
    if (err.code === 'auth/invalid-app-credential' || err.code === 'auth/app-not-authorized') {
      return 'Domain not authorized for Firebase Auth. Add your domain to Authorized Domains in Firebase Console.';
    }
    if (err.code === 'auth/billing-not-enabled') {
      return 'SMS verification requires billing enabled on your Firebase project.';
    }
    return err.message || 'Failed to send OTP. Please try again.';
  };

  const handleSendSignUpOtp = async (e) => {
    e.preventDefault();
    setAuthFormError('');
    setAuthFormSuccess('');

    if (!authName.trim()) {
      setAuthFormError('Full name is required');
      return;
    }
    const cleanPhone = authPhone.replace(/\D/g, '');
    if (!cleanPhone || cleanPhone.length < 10) {
      setAuthFormError('Please enter a valid 10-digit phone number');
      return;
    }
    if (authPassword.length < 8) {
      setAuthFormError('Password must be at least 8 characters long');
      return;
    }
    if (authPassword !== authConfirmPassword) {
      setAuthFormError('Passwords do not match');
      return;
    }

    setAuthFormLoading(true);
    try {
      const checkRes = await fetch('/api/auth/signup/check-phone', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: cleanPhone })
      });
      const checkData = await checkRes.json();
      if (!checkRes.ok) {
        throw new Error(checkData.error || 'Phone number is already registered');
      }

      const fullPhone = `+91${cleanPhone}`;
      const { RecaptchaVerifier, signInWithPhoneNumber } = await import('firebase/auth');
      const auth = await getFirebaseAuth();
      if (window.recaptchaVerifier) {
        try {
          window.recaptchaVerifier.clear();
        } catch (e) {}
        window.recaptchaVerifier = null;
      }
      window.recaptchaVerifier = new RecaptchaVerifier(auth, 'recaptcha-container', {
        'size': 'invisible'
      });

      const confirmation = await signInWithPhoneNumber(auth, fullPhone, window.recaptchaVerifier);
      setConfirmationResult(confirmation);
      setSignupStep('otp');
      setAuthOtpCode('');
      setAuthFormSuccess(`Verification OTP sent to +91 ${cleanPhone}`);
    } catch (err) {
      console.error('Send signup OTP failed:', err);
      if (window.recaptchaVerifier) {
        try {
          window.recaptchaVerifier.clear();
        } catch (e) {}
        window.recaptchaVerifier = null;
      }
      setAuthFormError(formatFirebaseAuthError(err));
    } finally {
      setAuthFormLoading(false);
    }
  };

  const handleVerifySignUpOtp = async (e) => {
    e.preventDefault();
    setAuthFormError('');
    setAuthFormSuccess('');

    if (!authOtpCode.trim() || authOtpCode.length !== 6) {
      setAuthFormError('Please enter a valid 6-digit OTP code');
      return;
    }
    if (!confirmationResult) {
      setAuthFormError('Verification session expired. Please go back and try again.');
      setSignupStep('details');
      return;
    }

    setAuthFormLoading(true);
    try {
      const result = await confirmationResult.confirm(authOtpCode);
      const firebaseToken = await result.user.getIdToken();

      const res = await fetch('/api/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: authName.trim(),
          phone: authPhone.replace(/\D/g, ''),
          password: authPassword,
          firebaseToken
        })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to complete sign up');
      }

      localStorage.setItem('jwt_token', data.token);
      localStorage.setItem('user_profile', JSON.stringify(data.user));
      setUser(data.user);
      setProfile({
        name: data.user.name,
        email: '',
        phone: data.user.phone
      });
      setMyBookings([]);

      setAuthName('');
      setAuthPhone('');
      setAuthPassword('');
      setAuthConfirmPassword('');
      setAuthOtpCode('');
      setSignupStep('details');
      setProfileSub(null);
    } catch (err) {
      console.error('Sign up error:', err);
      let errMsg = err.message;
      if (err.code === 'auth/invalid-verification-code') {
        errMsg = 'Invalid verification code. Please check the 6-digit OTP and try again.';
      } else if (err.code === 'auth/code-expired') {
        errMsg = 'Verification code has expired. Please resend OTP.';
      }
      setAuthFormError(errMsg);
    } finally {
      setAuthFormLoading(false);
    }
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    setAuthFormError('');
    setAuthFormSuccess('');

    if (!authPhone.trim()) {
      setAuthFormError('Phone number is required');
      return;
    }
    if (!authPassword) {
      setAuthFormError('Password is required');
      return;
    }

    setAuthFormLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: authPhone.replace(/\D/g, ''),
          password: authPassword
        })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Login failed');
      }

      localStorage.setItem('jwt_token', data.token);
      localStorage.setItem('user_profile', JSON.stringify(data.user));
      setUser(data.user);
      setProfile({
        name: data.user.name,
        email: '',
        phone: data.user.phone
      });

      const bookingsRes = await fetch('/api/bookings', {
        headers: { 'Authorization': `Bearer ${data.token}` }
      });
      if (bookingsRes.ok) {
        const bookingsData = await bookingsRes.json();
        const validBookings = (Array.isArray(bookingsData) ? bookingsData : []).filter(
          b => Number(b.advance_paid_amount || 0) > 0 && b.booking_status !== 'pending'
        );
        setMyBookings(validBookings);
      }

      setAuthPhone('');
      setAuthPassword('');
      setProfileSub(null);
    } catch (err) {
      console.error('Login error:', err);
      setAuthFormError(err.message || 'Login failed');
    } finally {
      setAuthFormLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setAuthFormError('');
    setAuthFormSuccess('');
    setAuthFormLoading(true);

    try {
      const { idToken, user: gUser } = await signInWithGoogle();

      const res = await fetch('/api/auth/google', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Google sign-in failed');
      }

      // If first-time Google user or needs mobile number verification
      if (data.needsPhone) {
        setGoogleAuthData({
          idToken,
          googleUser: data.googleUser || {
            email: gUser.email,
            name: gUser.displayName,
            picture: gUser.photoURL
          }
        });
        setAuthName(data.googleUser?.name || gUser.displayName || '');
        setAuthPhone('');
        setGoogleStep('phone');
        setAuthMode('google_phone');
        setAuthFormSuccess('Google account verified! Please enter your mobile number to complete registration.');
        return;
      }

      // Existing user with verified phone: log in immediately
      localStorage.setItem('jwt_token', data.token);
      localStorage.setItem('user_profile', JSON.stringify(data.user));
      setUser(data.user);
      setProfile({
        name: data.user.name,
        email: data.user.email || '',
        phone: data.user.phone ? `+91 ${data.user.phone}` : ''
      });

      const bookingsRes = await fetch('/api/bookings', {
        headers: { 'Authorization': `Bearer ${data.token}` }
      });
      if (bookingsRes.ok) {
        const bookingsData = await bookingsRes.json();
        const validBookings = (Array.isArray(bookingsData) ? bookingsData : []).filter(
          b => Number(b.advance_paid_amount || 0) > 0 && b.booking_status !== 'pending'
        );
        setMyBookings(validBookings);
      }

      setAuthPhone('');
      setAuthPassword('');
      setProfileSub(null);
    } catch (err) {
      console.error('Google sign-in error:', err);
      let errMsg = err.message || 'Google sign-in failed';
      if (err.code === 'auth/popup-closed-by-user') {
        errMsg = 'Google popup was closed before completing sign-in. Please try again.';
      } else if (err.code === 'auth/cancelled-popup-request') {
        errMsg = 'Only one sign-in popup can be active at a time.';
      } else if (err.code === 'auth/popup-blocked') {
        errMsg = 'Sign-in popup was blocked by your browser. Please allow popups for this site.';
      } else if (err.code === 'auth/unauthorized-domain') {
        errMsg = 'Current domain is not authorized in Firebase Console. Add it in Auth > Settings > Authorized domains.';
      }
      setAuthFormError(errMsg);
    } finally {
      setAuthFormLoading(false);
    }
  };

  const handleSendGooglePhoneOtp = async (e) => {
    e.preventDefault();
    setAuthFormError('');
    setAuthFormSuccess('');

    const cleanPhone = authPhone.replace(/\D/g, '');
    if (!cleanPhone || cleanPhone.length < 10) {
      setAuthFormError('Please enter a valid 10-digit mobile number');
      return;
    }

    setAuthFormLoading(true);
    try {
      // 1. Check if phone is available
      const checkRes = await fetch('/api/auth/signup/check-phone', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: cleanPhone })
      });
      const checkData = await checkRes.json();
      if (!checkRes.ok) {
        throw new Error(checkData.error || 'Phone number is already registered');
      }

      // 2. Trigger Firebase Phone OTP
      const fullPhone = `+91${cleanPhone}`;
      const { RecaptchaVerifier, signInWithPhoneNumber } = await import('firebase/auth');
      const auth = await getFirebaseAuth();
      if (window.recaptchaVerifier) {
        try {
          window.recaptchaVerifier.clear();
        } catch (e) {}
        window.recaptchaVerifier = null;
      }
      window.recaptchaVerifier = new RecaptchaVerifier(auth, 'recaptcha-container', {
        size: 'invisible'
      });

      const confirmation = await signInWithPhoneNumber(auth, fullPhone, window.recaptchaVerifier);
      setConfirmationResult(confirmation);
      setGoogleStep('otp');
      setAuthOtpCode('');
      setAuthFormSuccess(`Verification OTP sent to +91 ${cleanPhone}`);
    } catch (err) {
      console.error('Send Google phone OTP failed:', err);
      if (window.recaptchaVerifier) {
        try {
          window.recaptchaVerifier.clear();
        } catch (e) {}
        window.recaptchaVerifier = null;
      }
      setAuthFormError(formatFirebaseAuthError(err));
    } finally {
      setAuthFormLoading(false);
    }
  };

  const handleVerifyGooglePhoneOtp = async (e) => {
    e.preventDefault();
    setAuthFormError('');
    setAuthFormSuccess('');

    if (!authOtpCode.trim() || authOtpCode.length !== 6) {
      setAuthFormError('Please enter a valid 6-digit OTP code');
      return;
    }
    if (!confirmationResult || !googleAuthData?.idToken) {
      setAuthFormError('Verification session expired. Please restart Google sign in.');
      setAuthMode('login');
      return;
    }

    setAuthFormLoading(true);
    try {
      const result = await confirmationResult.confirm(authOtpCode);
      const phoneToken = await result.user.getIdToken();

      const res = await fetch('/api/auth/google/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          googleToken: googleAuthData.idToken,
          phoneToken,
          name: authName.trim() || googleAuthData.googleUser?.name || 'Player',
          phone: authPhone.replace(/\D/g, '')
        })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to complete registration');
      }

      localStorage.setItem('jwt_token', data.token);
      localStorage.setItem('user_profile', JSON.stringify(data.user));
      setUser(data.user);
      setProfile({
        name: data.user.name,
        email: data.user.email || '',
        phone: data.user.phone ? `+91 ${data.user.phone}` : ''
      });

      const bookingsRes = await fetch('/api/bookings', {
        headers: { 'Authorization': `Bearer ${data.token}` }
      });
      if (bookingsRes.ok) {
        const bookingsData = await bookingsRes.json();
        const validBookings = (Array.isArray(bookingsData) ? bookingsData : []).filter(
          b => Number(b.advance_paid_amount || 0) > 0 && b.booking_status !== 'pending'
        );
        setMyBookings(validBookings);
      }

      setAuthName('');
      setAuthPhone('');
      setAuthOtpCode('');
      setGoogleAuthData(null);
      setProfileSub(null);
    } catch (err) {
      console.error('Google registration completion failed:', err);
      let errMsg = err.message;
      if (err.code === 'auth/invalid-verification-code') {
        errMsg = 'Invalid verification code. Please check the 6-digit OTP and try again.';
      } else if (err.code === 'auth/code-expired') {
        errMsg = 'Verification code has expired. Please resend OTP.';
      }
      setAuthFormError(errMsg);
    } finally {
      setAuthFormLoading(false);
    }
  };

  const handleSendResetOtp = async (e) => {
    e.preventDefault();
    setAuthFormError('');
    setAuthFormSuccess('');

    const cleanPhone = authPhone.replace(/\D/g, '');
    if (!cleanPhone || cleanPhone.length < 10) {
      setAuthFormError('Please enter a valid 10-digit phone number');
      return;
    }

    setAuthFormLoading(true);
    try {
      const checkRes = await fetch('/api/auth/forgot-password/verify-user', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: cleanPhone })
      });
      const checkData = await checkRes.json();
      if (!checkRes.ok) {
        throw new Error(checkData.error || 'No account found with this phone number');
      }

      const fullPhone = `+91${cleanPhone}`;
      const { RecaptchaVerifier, signInWithPhoneNumber } = await import('firebase/auth');
      const auth = await getFirebaseAuth();
      if (window.recaptchaVerifier) {
        try {
          window.recaptchaVerifier.clear();
        } catch (e) {}
        window.recaptchaVerifier = null;
      }
      window.recaptchaVerifier = new RecaptchaVerifier(auth, 'recaptcha-container', {
        'size': 'invisible'
      });

      const confirmation = await signInWithPhoneNumber(auth, fullPhone, window.recaptchaVerifier);
      setConfirmationResult(confirmation);
      setForgotStep('otp');
      setAuthOtpCode('');
      setAuthFormSuccess(`OTP sent to +91 ${cleanPhone}`);
    } catch (err) {
      console.error('Send reset OTP failed:', err);
      if (window.recaptchaVerifier) {
        try {
          window.recaptchaVerifier.clear();
        } catch (e) {}
        window.recaptchaVerifier = null;
      }
      setAuthFormError(formatFirebaseAuthError(err));
    } finally {
      setAuthFormLoading(false);
    }
  };

  const handleVerifyResetOtp = async (e) => {
    e.preventDefault();
    setAuthFormError('');
    setAuthFormSuccess('');

    if (!authOtpCode.trim() || authOtpCode.length !== 6) {
      setAuthFormError('Please enter a valid 6-digit OTP code');
      return;
    }
    if (!confirmationResult) {
      setAuthFormError('Session expired. Please request a new OTP code.');
      setForgotStep('phone');
      return;
    }

    setAuthFormLoading(true);
    try {
      const result = await confirmationResult.confirm(authOtpCode);
      const firebaseToken = await result.user.getIdToken();
      setVerifiedFirebaseToken(firebaseToken);
      setForgotStep('reset');
      setAuthNewPassword('');
      setAuthConfirmPassword('');
      setAuthFormSuccess('Phone verified. Create a new password below.');
    } catch (err) {
      console.error('OTP confirmation failed:', err);
      let errMsg = err.message;
      if (err.code === 'auth/invalid-verification-code') {
        errMsg = 'Invalid verification code. Please check the 6-digit OTP and try again.';
      } else if (err.code === 'auth/code-expired') {
        errMsg = 'Verification code has expired. Please request a new OTP.';
      }
      setAuthFormError(errMsg);
    } finally {
      setAuthFormLoading(false);
    }
  };

  const handleResetPasswordSubmit = async (e) => {
    e.preventDefault();
    setAuthFormError('');
    setAuthFormSuccess('');

    if (authNewPassword.length < 8) {
      setAuthFormError('New password must be at least 8 characters long');
      return;
    }
    if (authNewPassword !== authConfirmPassword) {
      setAuthFormError('Passwords do not match');
      return;
    }

    setAuthFormLoading(true);
    try {
      const cleanPhone = authPhone.replace(/\D/g, '');
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: cleanPhone,
          firebaseToken: verifiedFirebaseToken,
          newPassword: authNewPassword
        })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Password reset failed');
      }

      localStorage.setItem('jwt_token', data.token);
      localStorage.setItem('user_profile', JSON.stringify(data.user));
      setUser(data.user);
      setProfile({
        name: data.user.name,
        email: '',
        phone: data.user.phone
      });

      setAuthPhone('');
      setAuthNewPassword('');
      setAuthConfirmPassword('');
      setVerifiedFirebaseToken(null);
      setAuthMode('login');
      setForgotStep('phone');
      setProfileSub(null);
    } catch (err) {
      console.error('Password reset failed:', err);
      setAuthFormError(err.message || 'Failed to update password');
    } finally {
      setAuthFormLoading(false);
    }
  };

  const handleSignOut = () => {
    localStorage.removeItem('jwt_token');
    localStorage.removeItem('user_profile');
    setUser(null);
    setMyBookings([]);
    setProfile({ name: 'Guest Player', email: '', phone: '' });
    setProfileSub(null);
    setOtpStep('phone');
    setPhoneNumber('');
    setOtpCode('');
    setConfirmationResult(null);
  };

  // Dynamic Stats Calculations
  const getStats = () => {
    const validBookings = myBookings.filter(b => Number(b.advance_paid_amount || 0) > 0 && b.booking_status !== 'pending');
    const total = validBookings.length;
    const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    const currentTimeIST = new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour12: false }).slice(0, 5);

    const upcoming = validBookings.filter(b => {
      const slotDate = b.slot?.date || b.date;
      const slotStartTime = b.slot?.start_time || b.start_time;
      if (!slotDate) return false;
      if (slotDate > todayStr) return true;
      if (slotDate === todayStr && slotStartTime) {
        return slotStartTime > currentTimeIST;
      }
      return false;
    }).length;

    return { total, upcoming };
  };

  // Cutoff eligibility checker (4 hours)
  const isEligibleForCancellation = (booking) => {
    const slotDate = booking?.slot?.date || booking?.date;
    const slotStartTime = booking?.slot?.start_time || booking?.start_time;
    if (!slotDate || !slotStartTime) return false;
    const [year, month, day] = slotDate.split('-').map(Number);
    const [hour, minute] = slotStartTime.split(':').map(Number);
    const slotStartTimeDate = new Date(year, month - 1, day, hour, minute, 0, 0);

    const timeDiffMs = slotStartTimeDate.getTime() - Date.now();
    const timeDiffHours = timeDiffMs / (1000 * 60 * 60);
    return timeDiffHours >= 4;
  };

  const handleLightboxOpen = (idx) => {
    setLightboxIndex(idx);
    setLightboxOpen(true);
  };

  const handleLightboxNext = () => {
    setLightboxIndex((prev) => (prev + 1) % galleryImages.length);
  };

  const handleLightboxPrev = () => {
    setLightboxIndex((prev) => (prev - 1 + galleryImages.length) % galleryImages.length);
  };

  const handleLiveTeaserClick = () => {
    setCurrentTab('book');
    const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    if (selectedDate !== todayStr) {
      setSelectedDate(todayStr);
    }
    setTimeout(() => {
      if (liveTeaserSlotId) {
        const slotElement = document.getElementById(liveTeaserSlotId);
        if (slotElement) {
          slotElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
          slotElement.classList.add('ring-2', 'ring-[#22c55e]');
          setTimeout(() => slotElement.classList.remove('ring-2', 'ring-[#22c55e]'), 2000);
        }
      }
    }, 200);
  };


  // Identify first upcoming available slot for highlighting and landing
  const firstAvailableSlot = slots.find(s => {
    const sDate = s.date || selectedDate;
    const isPast = sDate < todayIST || (sDate === todayIST && s.start_time <= currentTimeIST);
    return s.status === 'available' && !isPast;
  });
  const firstAvailableSlotId = firstAvailableSlot?.id;

  const stats = getStats();

  const rawPath = window.location.pathname.toLowerCase();
  const currentPath = rawPath === '/' ? '/' : rawPath.replace(/\/$/, '');
  const validPaths = ['/', '/admin', '/book', '/passes', '/profile', '/home', '/contact', '/contact-us'];

  if (currentPath === '/admin') {
    return <AdminApp />;
  }

  if (!validPaths.includes(currentPath)) {
    return (
      <NotFound 
        onNavigate={(tab) => {
          window.history.pushState({}, '', '/');
          setCurrentTab(tab);
        }} 
      />
    );
  }

  return (
    <div className="min-h-screen w-full bg-[#070707] text-white flex flex-col justify-between">
    <div className="relative flex flex-col items-center pb-24 w-full max-w-md mx-auto md:max-w-none md:mx-0 md:pb-0 flex-grow">
      
      {/* HEADER SECTION (EXCEPT ON HOME SCREEN) */}
      {currentTab !== 'home' && !profileSub && (
        <header className="w-full flex items-center justify-between pb-3 px-6 pt-6 mb-2 border-b border-neutral-900">
          <span className="text-xs font-bold uppercase tracking-widest text-[#22c55e] flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-[#22c55e]"></span>
            {currentTab === 'book' && 'Slots Selection'}
            {currentTab === 'passes' && 'Voucher List'}
            {currentTab === 'profile' && 'User Dashboard'}
            {currentTab === 'contact' && 'Contact Us'}
          </span>
          <span className="text-[10px] font-bold text-neutral-500 uppercase tracking-widest">
            {publicSettings.turf_name}
          </span>
        </header>
      )}

      {/* --- TAB CONTENT CONTAINER --- */}

      {/* 1. HOME TAB */}
      {currentTab === 'home' && (
        <main className="flex-1 w-full flex flex-col">
          
          {/* A. HERO SECTION */}
          {/* Mobile: 320px tall centered card | Desktop: full-bleed tall split */}
          <section className="relative w-full h-[320px] md:h-[520px] overflow-hidden flex items-center justify-center md:justify-start">
            <div className="absolute inset-0 z-0">
              <img 
                src="/turf_hero.webp" 
                alt="Golden Arm Turf" 
                width="1200" 
                height="520" 
                fetchPriority="high"
                decoding="async"
                className="w-full h-full object-cover animate-fade-scale"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#070707] via-black/50 to-transparent md:bg-gradient-to-r md:from-black/90 md:via-black/60 md:to-transparent"></div>
            </div>

            {/* Mobile hero content — centered */}
            <div className="relative z-10 text-center px-6 flex flex-col items-center md:hidden">
              <div className="border border-[#22c55e]/60 bg-black/40 text-[#22c55e] px-3 py-0.5 text-[9px] font-bold uppercase tracking-widest flex items-center gap-2 mb-3">
                <span className="w-1.5 h-1.5 rounded-full bg-[#22c55e] animate-pulse"></span>
                {is24Hours ? 'Open 24 Hours' : `${formatTime12h(publicSettings.operating_hours_start)} – ${formatTime12h(publicSettings.operating_hours_end)}`}
              </div>
              {user && (
                <div className="text-[10px] font-bold text-[#22c55e] uppercase tracking-widest mb-2">
                  Hi, {user.name}
                </div>
              )}
              <h1 className="text-[1.85rem] sm:text-[2.25rem] font-black tracking-wider uppercase text-white leading-none">
                GOLDEN ARM
              </h1>
              <h1 className="text-[3rem] sm:text-[3.5rem] font-black tracking-wider uppercase text-[#22c55e] leading-none mt-0.5">
                SPORTS TURF
              </h1>
              <p className="text-neutral-300 text-[9px] font-bold uppercase tracking-widest mt-2 max-w-[280px]">
                Alakode's 5-a-side turf for football &amp; cricket.
              </p>
              <button
                onClick={() => setCurrentTab('book')}
                className="mt-6 px-8 py-3.5 bg-[#22c55e] text-black font-extrabold text-[11px] uppercase tracking-widest rounded-none border border-black hover:bg-[#1db252] transition shadow-[3px_3px_0px_#000000] active:translate-x-0.5 active:translate-y-0.5 active:shadow-[1px_1px_0px_#000]"
              >
                BOOK A SLOT &rarr;
              </button>
            </div>

            {/* Desktop hero content — left-aligned, large */}
            <div className="relative z-10 hidden md:flex flex-col items-start px-16 max-w-3xl">
              <div className="border border-[#22c55e]/60 bg-black/40 text-[#22c55e] px-4 py-1 text-[10px] font-bold uppercase tracking-widest flex items-center gap-2 mb-5">
                <span className="w-2 h-2 rounded-full bg-[#22c55e] animate-pulse"></span>
                {is24Hours 
                  ? 'Open 24 Hours • Alakode, Kerala'
                  : `${formatTime12h(publicSettings.operating_hours_start)} – ${formatTime12h(publicSettings.operating_hours_end)} • Alakode, Kerala`}
              </div>
              {user && (
                <div className="text-xs font-bold text-[#22c55e] uppercase tracking-widest mb-3">
                  Welcome back, {user.name}
                </div>
              )}
              <h1 className="text-[4rem] lg:text-[5rem] font-black tracking-wider uppercase text-white leading-none">
                GOLDEN ARM
              </h1>
              <h1 className="text-[5.5rem] lg:text-[6.5rem] font-black tracking-wider uppercase text-[#22c55e] leading-none">
                SPORTS TURF
              </h1>
              <p className="text-neutral-400 text-sm font-bold uppercase tracking-widest mt-4 max-w-md">
                Alakode's 5-a-side turf for football &amp; cricket.
              </p>
              <div className="flex items-center gap-4 mt-8">
                <button
                  onClick={() => setCurrentTab('book')}
                  className="px-10 py-4 bg-[#22c55e] text-black font-extrabold text-sm uppercase tracking-widest rounded-none border border-black hover:bg-[#1db252] transition shadow-[4px_4px_0px_#000000] hover:shadow-[2px_2px_0px_#000] active:translate-x-1 active:translate-y-1"
                >
                  BOOK A SLOT &rarr;
                </button>
                <button
                  onClick={() => {
                    document.querySelector('.gallery-anchor')?.scrollIntoView({ behavior: 'smooth' });
                  }}
                  className="px-10 py-4 border border-neutral-700 text-neutral-300 font-bold text-sm uppercase tracking-widest rounded-none hover:border-white hover:text-white transition"
                >
                  SEE GALLERY
                </button>
              </div>
            </div>
          </section>

          {/* B. LIVE AVAILABILITY TEASER */}
          <section className="w-full px-6 py-2 bg-neutral-950 border-y border-neutral-900 md:px-16">
            <div className="md:max-w-7xl md:mx-auto">
            <button
              onClick={handleLiveTeaserClick}
              className="w-full flex items-center justify-between py-2 text-left text-xs font-bold hover:opacity-80 transition group"
            >
              <span className="flex items-center gap-2 text-white">
                <Sparkles className="w-4 h-4 text-[#22c55e] animate-bounce" />
                <span>{liveTeaserText}</span>
              </span>
              <span className="text-[10px] text-[#22c55e] uppercase tracking-wider flex items-center gap-0.5 group-hover:translate-x-1 transition-transform">
                Book <ChevronRight className="w-3.5 h-3.5" />
              </span>
            </button>
            </div>
          </section>

          {/* C. WHY BOOK HERE */}
          <section className="scroll-reveal w-full px-6 py-8 md:px-16 md:py-16 border-b border-neutral-900">
            <div className="md:max-w-7xl md:mx-auto">
              <h3 className="text-[10px] font-bold text-neutral-500 uppercase tracking-widest mb-5 md:text-xs md:mb-10">
                WHY PLAY WITH US?
              </h3>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-6">
                {[
                  { icon: '💡', title: 'Floodlit turf', desc: 'Vibrant high-mast lights for night games' },
                  { icon: '🌿', title: 'QUALITY SYNTHETIC SURFACE', desc: 'Resurfaced shock-absorbent synthetic surface' },
                  { icon: '🚿', title: 'Premium amenities', desc: 'Changing rooms, showers, and on-site parking' },
                  { icon: '⚡', title: 'Instant booking', desc: 'Book slots securely online in seconds' }
                ].map((card, i) => (
                  <div
                    key={i}
                    className="border border-neutral-900 bg-neutral-950/40 p-4 md:p-6 hover:border-neutral-700 hover:bg-neutral-900/30 transition active:scale-98"
                  >
                    <span className="text-2xl md:text-4xl block mb-2 md:mb-4">{card.icon}</span>
                    <h4 className="text-xs md:text-sm font-black text-white uppercase tracking-tight mb-1 md:mb-2">{card.title}</h4>
                    <p className="text-[9px] md:text-xs text-neutral-500 leading-normal font-medium">{card.desc}</p>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* D. PHOTO GALLERY SECTION */}
          <section className="scroll-reveal gallery-anchor w-full py-8 border-t border-neutral-900 md:py-16 md:border-t-0">
            <div className="md:max-w-7xl md:mx-auto md:px-16">
              <h3 className="text-[10px] font-bold text-neutral-500 uppercase tracking-widest mb-4 px-6 md:px-0 md:text-xs md:mb-8">
                COURT GALLERY
              </h3>
              {/* Mobile: horizontal scroll */}
              <div className="flex md:hidden gap-3 overflow-x-auto px-6 pb-4 no-scrollbar snap-x snap-mandatory scroll-smooth">
                {galleryImages.map((img, idx) => (
                  <button
                    key={idx}
                    onClick={() => handleLightboxOpen(idx)}
                    className="flex-shrink-0 w-[180px] h-[120px] border border-neutral-900 bg-neutral-950 relative overflow-hidden snap-center hover:border-[#22c55e]/50 transition"
                  >
                    <img src={img.src} alt={img.caption} loading="lazy" decoding="async" className="w-full h-full object-cover hover:scale-105 transition duration-300" />
                    <div className="absolute bottom-0 inset-x-0 bg-black/80 px-2 py-1 text-[8px] font-bold uppercase tracking-wider text-neutral-400 text-left truncate">{img.caption}</div>
                  </button>
                ))}
              </div>
              {/* Desktop: grid */}
              <div className="hidden md:grid grid-cols-3 gap-4">
                {galleryImages.map((img, idx) => (
                  <button
                    key={idx}
                    onClick={() => handleLightboxOpen(idx)}
                    className="w-full h-[220px] border border-neutral-900 bg-neutral-950 relative overflow-hidden hover:border-[#22c55e]/50 transition group"
                  >
                    <img src={img.src} alt={img.caption} loading="lazy" decoding="async" className="w-full h-full object-cover group-hover:scale-105 transition duration-500" />
                    <div className="absolute bottom-0 inset-x-0 bg-black/80 px-3 py-2 text-[9px] font-bold uppercase tracking-wider text-neutral-400 text-left truncate">{img.caption}</div>
                  </button>
                ))}
              </div>
              <p className="text-[8px] text-neutral-600 text-center uppercase tracking-widest font-bold mt-4 md:hidden">Swipe to explore • Tap to expand</p>
              <p className="hidden md:block text-[9px] text-neutral-600 text-center uppercase tracking-widest font-bold mt-4">Click any photo to expand</p>
            </div>
          </section>

          {/* REVIEWS & TESTIMONIALS SECTION */}
          {reviewsData && reviewsData.reviews && Array.isArray(reviewsData.reviews) && reviewsData.reviews.length > 0 && (
            <section className="scroll-reveal w-full py-8 border-t border-neutral-900 md:py-16">
              <div className="md:max-w-7xl md:mx-auto md:px-16 text-center">
                <div className="flex justify-between items-end mb-8 px-6 md:px-0">
                  <div className="text-left">
                    <h3 className="text-[10px] md:text-xs font-bold text-neutral-500 uppercase tracking-widest mb-1">
                      Google Maps Reviews
                    </h3>
                    <div className="flex items-center gap-2">
                      <span className="text-xl md:text-2xl font-black text-white">{reviewsData.rating || 5}</span>
                      <span className="text-[#22c55e] text-sm md:text-base font-black">★★★★★</span>
                      <span className="text-[9px] md:text-xs text-neutral-500 font-bold uppercase">
                        ({reviewsData.total_ratings || 0} Reviews)
                      </span>
                    </div>
                  </div>
                  <a
                    href="https://maps.google.com/?q=Golden+Arm+Turf+Alakode"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-4 py-2 border border-neutral-800 text-neutral-400 hover:border-[#22c55e] hover:text-[#22c55e] font-bold text-[9px] uppercase tracking-wider transition"
                  >
                    Write a Review
                  </a>
                </div>

                {/* Animated BounceCards stack */}
                <div className="w-full flex justify-center py-6 overflow-hidden min-h-[260px]">
                  <Suspense fallback={<div className="h-[220px] w-full flex items-center justify-center text-neutral-600 text-xs">Loading reviews...</div>}>
                    <BounceCards
                      cards={reviewsData.reviews.slice(0, 5).map((r, idx) => (
                        <div key={idx} className="w-full h-full flex flex-col justify-between p-4 text-left select-none">
                          <div>
                            <div className="flex items-center justify-between mb-2">
                              <span className="text-[10px] font-black text-white uppercase truncate max-w-[125px]">
                                {r.author_name}
                              </span>
                              <span className="text-[#22c55e] text-[8px]">
                                {"★".repeat(Math.round(r.rating || 5))}
                              </span>
                            </div>
                            <p className="text-[9.5px] text-neutral-400 font-medium leading-relaxed line-clamp-4">
                              "{r.text}"
                            </p>
                          </div>
                          <span className="text-[8px] text-neutral-600 font-bold uppercase block mt-1">
                            {r.relative_time_description}
                          </span>
                        </div>
                      ))}
                      containerWidth={320}
                      containerHeight={220}
                      animationDelay={0.2}
                      animationStagger={0.06}
                      enableHover={true}
                    />
                  </Suspense>
                </div>
                <p className="text-[8px] text-neutral-600 uppercase tracking-widest font-bold mt-2">
                  Hover or tap reviews to inspect details
                </p>
              </div>
            </section>
          )}

          {/* E+F. PRICING & LOCATION — stacked on mobile, side-by-side on desktop */}
          <section className="scroll-reveal w-full border-t border-neutral-900 md:py-16">
            <div className="md:max-w-7xl md:mx-auto md:px-16 md:grid md:grid-cols-2 md:gap-8">

              {/* Pricing card */}
              <div className="px-6 py-6 md:px-0 md:py-0 bg-neutral-950/30 md:bg-transparent border-b border-neutral-900 md:border-0">
                <h4 className="text-[9px] md:text-xs font-bold text-neutral-500 uppercase tracking-widest mb-4">
                  TURF BOOKING RATES
                </h4>
                <div className="border border-neutral-900 bg-neutral-950 p-4 md:p-8">
                  <div className="grid grid-cols-3 gap-2 text-center divide-x divide-neutral-900">
                    <div>
                      <span className="text-[8px] md:text-[10px] text-neutral-500 block uppercase font-bold">Rates</span>
                      <span className="text-xs md:text-xl font-black text-white mt-1 block">
                        ₹{publicSettings.price_per_slot_day || 1200} - {publicSettings.price_per_slot_night || 1500}
                      </span>
                      <span className="text-[8px] text-neutral-500 block uppercase font-semibold mt-0.5">(60 Mins per slot)</span>
                    </div>
                    <div>
                      <span className="text-[8px] md:text-[10px] text-neutral-500 block uppercase font-bold">Hours</span>
                      <span className="text-xs md:text-xl font-black text-white mt-1 block">
                        {is24Hours ? '24 Hours' : `${formatTime12h(publicSettings.operating_hours_start)} - ${formatTime12h(publicSettings.operating_hours_end)}`}
                      </span>
                    </div>
                    <div>
                      <span className="text-[8px] md:text-[10px] text-neutral-500 block uppercase font-bold">Sports</span>
                      <span className="text-xs md:text-xl font-black text-white mt-1 block">Football / Cricket</span>
                    </div>
                  </div>
                  <p className="text-[9px] text-neutral-400 mt-4 text-center font-medium border-t border-neutral-900 pt-3">
                    Sports Turf Booking — Book our football and cricket turf by selecting your preferred available slot.
                  </p>
                </div>
              </div>

              {/* Location card */}
              <div className="px-6 py-8 md:px-0 md:py-0">
                <h3 className="text-[10px] md:text-xs font-bold text-neutral-500 uppercase tracking-widest mb-4">
                  COURT LOCATION
                </h3>
                <div className="border border-neutral-900 bg-neutral-950 p-4 md:p-6">
                  <div className="w-full h-[150px] md:h-[200px] border border-neutral-900 mb-4 bg-[#070707] overflow-hidden">
                    <iframe
                      title="Golden Arm Turf Location Map"
                      width="100%"
                      height="100%"
                      style={{ border: 0 }}
                      loading="lazy"
                      allowFullScreen
                      src="https://maps.google.com/maps?q=Golden+Arm+Turf+Alakode&t=&z=15&ie=UTF8&iwloc=&output=embed"
                    ></iframe>
                  </div>
                  <span className="text-[8px] uppercase font-bold text-neutral-500 block">Address</span>
                  <p className="text-[10px] md:text-xs font-bold text-white mt-0.5 leading-relaxed">
                    Golden Arm Turf, Sports City Complex, Alakode, Kannur, Kerala – 670571
                  </p>
                  <a
                    href="https://maps.google.com/?q=Golden+Arm+Turf+Alakode"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-4 w-full py-3 border border-[#22c55e] text-[#22c55e] hover:bg-[#22c55e]/5 font-extrabold text-[10px] uppercase tracking-wider rounded-none transition flex items-center justify-center gap-1.5"
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    Get Directions on Map
                  </a>
                </div>
              </div>

            </div>
          </section>

          {/* G. SCROLL-TRIGGERED STICKY BOTTOM CTA */}
          {showStickyCTA && (
            <div className="fixed bottom-20 left-0 right-0 max-w-md mx-auto p-4 z-40 bg-neutral-950 border border-neutral-900 flex justify-between items-center animate-slide-up-sticky shadow-[0_-5px_20px_rgba(0,0,0,0.8)]">
              <div>
                <span className="text-[9px] uppercase font-bold text-[#22c55e] block tracking-wider">Golden Arm Turf</span>
                <span className="text-[10px] font-black text-white block uppercase mt-0.5">Court Open • book now</span>
              </div>
              <button
                onClick={() => {
                  setCurrentTab('book');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="px-6 py-2.5 bg-[#22c55e] text-black font-extrabold text-[10px] uppercase tracking-wider rounded-none"
              >
                Reserve Slot &rarr;
              </button>
            </div>
          )}

        </main>
      )}

      {/* 2. BOOK TAB */}
      {currentTab === 'book' && (
        <main id="booking-section-container" className="flex-1 w-full flex flex-col px-6">
          <div className="mb-6">
            <label className="text-[10px] font-bold uppercase tracking-wider text-neutral-500 block mb-2 px-1">
              Select Booking Date
            </label>
            <div className="flex gap-2 overflow-x-auto pb-2 no-scrollbar scroll-smooth">
              {dates.map((dateObj, idx) => {
                const dateStr = toLocalDateString(dateObj);
                const isSelected = selectedDate === dateStr;
                const isToday = idx === 0;
                
                const dayName = dateObj.toLocaleDateString('en-US', { weekday: 'short' });
                const dayNum = dateObj.getDate();

                return (
                  <button
                    id={`date-pill-${dateStr}`}
                    key={dateStr}
                    onClick={() => setSelectedDate(dateStr)}
                    className={`flex-shrink-0 flex flex-col items-center justify-center w-14 h-16 rounded-none border transition duration-200 ${
                      isSelected
                        ? 'bg-[#22c55e] border-black text-black font-extrabold shadow-[2px_2px_0px_rgba(255,255,255,0.08)]'
                        : 'bg-neutral-950 border-neutral-900 text-neutral-400 hover:border-neutral-800'
                    }`}
                  >
                    <span className="text-[9px] uppercase font-bold tracking-tighter opacity-80">
                      {isToday ? 'Today' : dayName}
                    </span>
                    <span className="text-base font-black tracking-tight leading-none mt-1">
                      {dayNum}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex-1">
            <div className="flex justify-between items-center mb-4 px-1">
              <label className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">
                Hourly Blocks
              </label>
              {slots.length > 0 && (
                <span className="text-[10px] text-[#22c55e] font-bold uppercase tracking-widest">
                  {slots.filter(s => {
                    const sDate = s.date || selectedDate;
                    const isPast = sDate < todayIST || (sDate === todayIST && s.start_time <= currentTimeIST);
                    return s.status === 'available' && !isPast;
                  }).length} Left
                </span>
              )}
            </div>

            {error && (
              <div className="border border-red-955 bg-red-955/20 p-5 rounded-none text-center mb-6">
                <AlertTriangle className="w-8 h-8 text-red-500 mx-auto mb-2" />
                <p className="text-xs text-neutral-300 font-bold mb-4">{error}</p>
                <button 
                  onClick={() => fetchSlots(selectedDate)}
                  className="px-4 py-2 border border-red-500 text-red-500 hover:bg-red-500/10 text-xs font-bold transition"
                >
                  Retry Connection
                </button>
              </div>
            )}

            {!loading && !error && slots.length === 0 && (
              <div className="border border-neutral-900 bg-neutral-955/40 p-6 rounded-none text-center mb-6 flex flex-col items-center">
                <Calendar className="w-10 h-10 text-neutral-700 mb-2" />
                <p className="text-xs font-bold text-white mb-1 uppercase tracking-wider">No Slots Available</p>
                <p className="text-[10px] text-neutral-500 mb-5 max-w-[220px]">
                  Hourly slots have not been generated for {formatDateDisplayShort(selectedDate)}.
                </p>
                <button
                  onClick={handleQuickSeed}
                  disabled={seeding}
                  className="w-full py-3 border border-[#22c55e] text-[#22c55e] hover:bg-[#22c55e]/10 text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 active:scale-[0.98] transition disabled:opacity-50"
                >
                  {seeding ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" /> Generating Slots...
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3.5 h-3.5" /> Auto-Generate Slots
                    </>
                  )}
                </button>
              </div>
            )}

            {loading && (
              <div className="flex flex-col items-center justify-center py-20">
                <Loader2 className="w-8 h-8 text-[#22c55e] animate-spin mb-2" />
                <p className="text-[10px] text-neutral-500 uppercase tracking-widest font-bold">Querying court schedule...</p>
              </div>
            )}

            {!loading && !error && slots.length > 0 && (
              <div 
                ref={slotsContainerRef}
                onWheel={handleSlotsWheel}
                onTouchStart={handleSlotsTouchStart}
                onTouchMove={handleSlotsTouchMove}
                onPointerDown={handleSlotsPointerDown}
                onKeyDown={handleSlotsKeyDown}
                onScroll={handleSlotsScroll}
                className="grid grid-cols-2 gap-3 max-h-[55vh] overflow-y-auto pr-1 no-scrollbar pb-10 md:pb-6 scroll-smooth"
              >
                {slots.map((slot) => {
                  const slotDate = slot.date || selectedDate;
                  const isBooked = slot.status === 'booked' || slot.status === 'blocked';
                  const isHeldByOthers = slot.status === 'held' && slot.held_by_user_id !== user?.id;
                  const isHeldByMe = slot.status === 'held' && slot.held_by_user_id === user?.id;
                  const isPast = slotDate < todayIST || (slotDate === todayIST && slot.start_time <= currentTimeIST);
                  const isDisabled = isBooked || isHeldByOthers || isPast;
                  const isFirstAvailable = firstAvailableSlotId === slot.id;
                  const isHighlighted12am = highlightedSlotTime === slot.start_time && slot.start_time === '00:00';
                  const defaultDayPrice = Number(publicSettings.price_per_slot_day ?? publicSettings.price_per_slot ?? 1200);
                  const defaultNightPrice = Number(publicSettings.price_per_slot_night ?? publicSettings.price_per_slot ?? 1500);
                  const expectedDefaultPrice = (slot.start_time >= '06:00' && slot.start_time < '18:00') ? defaultDayPrice : defaultNightPrice;
                  const isOfferPrice = Number(slot.price) !== expectedDefaultPrice;

                  return (
                    <button
                      id={slot.id}
                      key={slot.id}
                      onClick={() => handleOpenBooking(slot)}
                      disabled={isDisabled}
                      className={`p-3 border flex flex-col text-left transition relative rounded-none ${
                        isHighlighted12am
                          ? 'bg-[#22c55e]/15 border-[#22c55e] ring-2 ring-[#22c55e] shadow-[0_0_12px_rgba(34,197,94,0.3)] animate-pulse'
                          : isDisabled
                            ? 'bg-neutral-950 border-neutral-900 text-neutral-600 cursor-not-allowed select-none opacity-60'
                            : isOfferPrice
                              ? 'bg-amber-500/10 border-amber-400/70 hover:border-amber-300 hover:bg-amber-500/15 active:scale-[0.97] shadow-[0_0_12px_rgba(245,158,11,0.18)]'
                              : isHeldByMe
                                ? 'bg-neutral-900/60 border-[#22c55e] hover:border-[#22c55e] active:scale-[0.97]'
                                : isFirstAvailable
                                  ? 'bg-neutral-900/50 border-[#22c55e]/60 hover:border-[#22c55e] active:scale-[0.97] ring-1 ring-[#22c55e]/30'
                                  : 'bg-neutral-900/40 border-neutral-800 hover:border-[#22c55e] active:scale-[0.97] hover:bg-[#22c55e]/[0.02]'
                      }`}
                    >
                      <span className={`text-[9px] font-bold px-2 py-0.5 self-start mb-3 border ${
                        isDisabled 
                          ? 'bg-neutral-950 border-neutral-900 text-neutral-700' 
                          : isOfferPrice
                            ? 'bg-amber-500/20 border-amber-400/50 text-amber-300'
                            : 'bg-neutral-900 border-[#22c55e]/20 text-[#22c55e]'
                      }`}>
                        ₹{slot.price}
                      </span>
                      
                      <span className={`text-base font-black leading-none ${
                        isDisabled ? 'text-neutral-600' : isOfferPrice ? 'text-amber-100' : 'text-white'
                      }`}>
                        {formatTime12h(slot.start_time)}
                      </span>
                      <span className={`text-[10px] font-bold mt-1 ${
                        isDisabled ? 'text-neutral-700' : isOfferPrice ? 'text-amber-300/80' : 'text-neutral-400'
                      }`}>
                        to {formatTime12h(slot.end_time)}
                      </span>

                      {isHighlighted12am && (
                        <span className="absolute top-3 right-3 text-[9px] uppercase font-bold tracking-wider text-[#22c55e] border border-[#22c55e]/40 px-1 bg-[#22c55e]/20">
                          12 AM Slot
                        </span>
                      )}
                      {!isHighlighted12am && isBooked && (
                        <span className="absolute top-3 right-3 text-[9px] uppercase font-bold tracking-wider text-neutral-600">
                          Booked
                        </span>
                      )}
                      {!isHighlighted12am && isHeldByOthers && (
                        <span className="absolute top-3 right-3 text-[9px] uppercase font-bold tracking-wider text-neutral-600">
                          Held
                        </span>
                      )}
                      {!isHighlighted12am && isPast && !isBooked && (
                        <span className="absolute top-3 right-3 text-[9px] uppercase font-bold tracking-wider text-neutral-600">
                          Expired
                        </span>
                      )}
                      {!isHighlighted12am && isHeldByMe && !isPast && (
                        <span className="absolute top-3 right-3 text-[9px] uppercase font-bold tracking-wider text-[#22c55e] animate-pulse">
                          Your Hold
                        </span>
                      )}
                      {!isHighlighted12am && isOfferPrice && !isDisabled && !isHeldByMe && (
                        <span className="absolute top-3 right-3 text-[9px] uppercase font-bold tracking-wider text-amber-300 border border-amber-400/40 px-1 bg-amber-500/15">
                          Offer
                        </span>
                      )}
                      {!isHighlighted12am && !isOfferPrice && isFirstAvailable && !isDisabled && !isHeldByMe && (
                        <span className="absolute top-3 right-3 text-[9px] uppercase font-bold tracking-wider text-[#22c55e] border border-[#22c55e]/30 px-1 bg-[#22c55e]/10">
                          Available
                        </span>
                      )}
                    </button>
                  );
                })}

                {/* Automatically advance to Next Day when scrolled past 11-12 PM and held for 2s */}
                {(() => {
                  const currIdx = dates.findIndex(d => toLocalDateString(d) === selectedDate);
                  if (currIdx >= 0 && currIdx < dates.length - 1) {
                    const nextDateObj = dates[currIdx + 1];
                    const nextDateLabel = formatDateDisplayShort(toLocalDateString(nextDateObj));
                    return (
                      <div 
                        onClick={goToNextDay}
                        className={`relative overflow-hidden col-span-2 mt-2 min-h-[136px] pt-4 pb-14 px-4 md:py-8 md:px-5 border border-dashed transition text-center flex items-start md:items-center justify-between cursor-pointer group ${
                          isHoldingNextDay
                            ? 'border-[#22c55e] bg-[#22c55e]/10'
                            : 'border-[#22c55e]/30 bg-neutral-950/70 hover:bg-[#22c55e]/5'
                        }`}
                      >
                        {isHoldingNextDay && (
                          <>
                            <div className="absolute inset-0 bg-[#22c55e]/15 animate-hold-progress pointer-events-none" />
                            <div className="absolute top-0 left-0 right-0 h-1 bg-[#22c55e] animate-hold-progress pointer-events-none" />
                          </>
                        )}
                        <div className="relative z-10 flex flex-col text-left">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-400 group-hover:text-white transition">
                            {isHoldingNextDay ? `Switching to ${nextDateLabel}...` : `Next Day: ${nextDateLabel}`}
                          </span>
                          <span className="text-xs font-black text-[#22c55e] tracking-tight">
                            12:00 AM – 01:00 AM Slot &rarr;
                          </span>
                        </div>
                        <div className={`relative z-10 flex items-center gap-1.5 text-[9px] font-bold uppercase tracking-wider border px-2 py-1 transition ${
                          isHoldingNextDay
                            ? 'border-[#22c55e] bg-[#22c55e]/20 text-[#22c55e]'
                            : 'border-neutral-800 bg-neutral-900 text-neutral-500 group-hover:border-[#22c55e]/40 group-hover:text-[#22c55e]'
                        }`}>
                          <span>{isHoldingNextDay ? `Hold ${holdSecondsLeft}s...` : 'Hold 2s or Tap'}</span>
                          <ArrowDown className={`w-3 h-3 text-[#22c55e] ${isHoldingNextDay ? 'animate-pulse' : 'animate-bounce'}`} />
                        </div>
                      </div>
                    );
                  }
                  return null;
                })()}
              </div>
            )}
          </div>
        </main>
      )}

      {/* 3. PASSES TAB */}
      {currentTab === 'passes' && (
        <main className="flex-1 w-full flex flex-col px-6">
          {confirmedBooking ? (
            <div className="animate-in fade-in zoom-in-95 duration-200">
              <div className="flex flex-col items-center text-center">
                <div className="w-12 h-12 bg-[#22c55e]/10 flex items-center justify-center border border-[#22c55e]/30 mb-4">
                  <CheckCircle className="w-7 h-7 text-[#22c55e]" />
                </div>
                <h2 className="text-xl font-black text-white tracking-tight uppercase mb-1">
                  Confirmed!
                </h2>
                <p className="text-neutral-500 text-[9px] font-bold uppercase tracking-wider mb-5">
                  Slot details and reference receipt
                </p>

                <div className="w-full relative bg-neutral-950 border border-[#22c55e]/30 p-5 text-left mb-6 shadow-xl">
                  <div className="border-b border-dashed border-neutral-800 pb-4 mb-4">
                    <span className="text-[9px] font-bold text-[#22c55e] uppercase tracking-widest">
                      Golden Arm Turf
                    </span>
                    <h3 className="text-base font-black text-white mt-1 uppercase">
                      Court booking voucher
                    </h3>
                    <span className="text-[9px] text-neutral-600 block mt-1 font-mono uppercase">
                      REF: {confirmedBooking.id.substring(0, 8).toUpperCase()}
                    </span>
                  </div>

                  <div className="space-y-3.5 text-xs">
                    <div>
                      <span className="text-[9px] uppercase font-bold tracking-wider text-neutral-500 block">Date</span>
                      <span className="font-bold text-white mt-0.5 block">
                        {formatDateDisplayLong(confirmedBooking.slot?.date || confirmedBooking.date)}
                      </span>
                    </div>

                    <div>
                      <span className="text-[9px] uppercase font-bold tracking-wider text-neutral-500 block">Time Duration</span>
                      <span className="font-bold text-[#22c55e] mt-0.5 block">
                        {formatTime12h(confirmedBooking.slot?.start_time || confirmedBooking.start_time)} - {formatTime12h(confirmedBooking.slot?.end_time || confirmedBooking.end_time)}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <span className="text-[9px] uppercase font-bold tracking-wider text-neutral-500 block">Customer</span>
                        <span className="font-bold text-white mt-0.5 block truncate">
                          {confirmedBooking.customer_name || user?.name || 'Player'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[9px] uppercase font-bold tracking-wider text-neutral-500 block">Total Court Price</span>
                        <span className="font-bold text-white mt-0.5 block">
                          ₹{confirmedBooking.total_amount || confirmedBooking.slot?.price || confirmedBooking.slot_price || 1200}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-4 pt-1.5">
                      <div>
                        <span className="text-[9px] uppercase font-bold tracking-wider text-neutral-500 block">Paid (Online Advance)</span>
                        <span className="font-bold text-[#22c55e] mt-0.5 block">
                          ₹{confirmedBooking.advance_paid_amount}
                        </span>
                      </div>
                      <div>
                        <span className="text-[9px] uppercase font-bold tracking-wider text-neutral-500 block">Due at Venue</span>
                        <span className="font-bold text-amber-500 mt-0.5 block">
                          ₹{confirmedBooking.balance_amount}
                        </span>
                      </div>
                    </div>

                    <div className="p-3 bg-[#22c55e]/5 border border-[#22c55e]/15 text-[10px] text-neutral-400 font-bold uppercase tracking-wide">
                      Please pay the remaining ₹{confirmedBooking.balance_amount} at the venue
                    </div>

                    <div className="p-3 bg-red-950/10 border border-red-950/30 text-[9px] text-neutral-500 font-bold uppercase tracking-wide leading-normal">
                      All bookings are final. Advance payments are non-refundable once a slot is confirmed.
                    </div>

                    <div className="pt-2.5 border-t border-neutral-900">
                      <span className="text-[9px] uppercase font-bold tracking-wider text-neutral-500 block">Phone</span>
                      <span className="font-bold text-neutral-400 mt-0.5 block">
                        {confirmedBooking.customer_phone || user?.phone || ''}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <button
                onClick={() => setConfirmedBooking(null)}
                className="w-full py-4.5 bg-[#22c55e] text-black font-extrabold text-xs uppercase tracking-wider rounded-none"
              >
                Close Receipt
              </button>
            </div>
          ) : !user ? (
            <div className="border border-neutral-900 bg-neutral-950/20 p-8 text-center mt-4">
              <Lock className="w-8 h-8 text-neutral-700 mx-auto mb-2" />
              <p className="text-xs font-bold text-neutral-400 mb-1 uppercase tracking-wider">Authentication Required</p>
              <p className="text-[10px] text-neutral-500 max-w-[200px] mx-auto mb-6">
                Please log in from the Profile tab to view your booked passes.
              </p>
              <button
                onClick={() => setCurrentTab('profile')}
                className="w-full py-3 bg-[#22c55e] text-black font-extrabold text-xs uppercase tracking-wider rounded-none"
              >
                Go to Profile
              </button>
            </div>
          ) : (
            <div className="flex-grow flex flex-col">
              <h3 className="text-[10px] font-bold text-neutral-500 uppercase tracking-widest mb-4 px-1">
                Your Booked Passes
              </h3>

              {(() => {
                const validPasses = myBookings.filter(b => Number(b.advance_paid_amount || 0) > 0 && b.booking_status !== 'pending');
                if (validPasses.length === 0) {
                  return (
                    <div className="border border-neutral-900 bg-neutral-950/20 p-8 text-center mt-4">
                      <History className="w-8 h-8 text-neutral-700 mx-auto mb-2" />
                      <p className="text-xs font-bold text-neutral-400 mb-1 uppercase tracking-wider">No Passes Found</p>
                      <p className="text-[10px] text-neutral-500 max-w-[200px] mx-auto mb-6">
                        You haven't booked any slots yet.
                      </p>
                      <button
                        onClick={() => setCurrentTab('book')}
                        className="w-full py-3 bg-[#22c55e] text-black font-extrabold text-xs uppercase tracking-wider rounded-none"
                      >
                        Go to Slots Board
                      </button>
                    </div>
                  );
                }
                return (
                  <div className="space-y-4 max-h-[60vh] overflow-y-auto no-scrollbar pr-1 pb-6">
                    {validPasses.map((b) => {
                    const isCancelled = b.booking_status === 'cancelled';
                    
                    // Check if upcoming in venue timezone
                    const slotDateStr = b.slot?.date || b.date;
                    const slotStartTimeStr = b.slot?.start_time || b.start_time;
                    const slotEndTimeStr = b.slot?.end_time || b.end_time;
                    if (!slotDateStr || !slotStartTimeStr) return null;
                    const todayISTStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
                    const currentISTTimeStr = new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour12: false }).slice(0, 5);
                    const isUpcoming = slotDateStr > todayISTStr || (slotDateStr === todayISTStr && slotStartTimeStr > currentISTTimeStr);

                    const isPastDeadline = b.cancellation_deadline ? new Date(b.cancellation_deadline).getTime() <= Date.now() : true;
                    
                    return (
                      <button 
                        type="button"
                        key={b.id} 
                        className={`w-full text-left border bg-neutral-950/40 p-4 hover:border-neutral-700 cursor-pointer transition relative ${
                          isCancelled ? 'border-neutral-955 bg-neutral-955/20 opacity-55' : 'border-neutral-900'
                        }`}
                        onClick={() => setConfirmedBooking(b)}
                      >
                        {isCancelled ? (
                          <span className="absolute top-4 right-4 text-[9px] uppercase font-bold text-red-500 tracking-wider">
                            Cancelled
                          </span>
                        ) : (
                          <span className="absolute top-4 right-4 text-[9px] uppercase font-bold text-neutral-600 tracking-wider">
                            Tap to View
                          </span>
                        )}

                        <div className="text-[9px] font-mono text-neutral-600 uppercase mb-2">
                          ID: {b.id.substring(0, 8).toUpperCase()}
                        </div>

                        <div className="text-sm font-black text-white uppercase">
                          {formatTime12h(slotStartTimeStr)} - {formatTime12h(slotEndTimeStr || slotStartTimeStr)}
                        </div>

                        <div className="text-xs font-bold text-[#22c55e] mt-1">
                          {formatDateDisplayShort(slotDateStr)}
                        </div>

                        <div className="grid grid-cols-3 gap-2 mt-3 pt-3 border-t border-neutral-900/60 text-[10px] text-neutral-400">
                          <div>
                            <span className="block text-neutral-600 font-bold uppercase text-[8px] tracking-wider">Player</span>
                            <span className="font-bold text-neutral-300 truncate block">{b.customer_name || user?.name || 'Player'}</span>
                          </div>
                          <div>
                            <span className="block text-neutral-600 font-bold uppercase text-[8px] tracking-wider">Paid</span>
                            <span className="text-[#22c55e] font-bold block">₹{b.advance_paid_amount}</span>
                          </div>
                          <div>
                            <span className="block text-neutral-600 font-bold uppercase text-[8px] tracking-wider">At Venue</span>
                            <span className="font-bold text-amber-500 block">₹{b.balance_amount}</span>
                          </div>
                        </div>


                      </button>
                    );
                  })}
                </div>
                );
              })()}

              {/* Payment Verification / Missing Receipt Helper */}
              <div className="mt-4 mb-6 border border-neutral-800 bg-neutral-950/70 p-4">
                <button
                  type="button"
                  onClick={() => setShowRecoverBox(!showRecoverBox)}
                  className="w-full flex items-center justify-between text-left text-xs font-bold text-neutral-300 hover:text-white transition cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <Search className="w-4 h-4 text-[#22c55e]" />
                    Missing confirmation receipt after payment?
                  </span>
                  <span className="text-[10px] text-[#22c55e] font-black uppercase tracking-wider">
                    {showRecoverBox ? 'Hide' : 'Verify Order ID'}
                  </span>
                </button>

                {showRecoverBox && (
                  <form onSubmit={handleRecoverOrder} className="mt-3 pt-3 border-t border-neutral-800 space-y-2.5">
                    <p className="text-[10px] text-neutral-400 leading-relaxed">
                      If payment was debited from your bank/UPI app but the receipt didn't show, enter your <strong className="text-white">Cashfree Order ID</strong> (from SMS or bank note, e.g. <span className="font-mono text-[#22c55e]">cf_...</span>) to immediately fetch and confirm your receipt:
                    </p>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={recoverOrderId}
                        onChange={(e) => setRecoverOrderId(e.target.value)}
                        placeholder="e.g. cf_xxxxxxxx_xxxxxxxx"
                        className="flex-1 bg-neutral-900 border border-neutral-700 px-3 py-2 text-xs text-white placeholder-neutral-500 font-mono focus:border-[#22c55e] outline-none"
                      />
                      <button
                        type="submit"
                        disabled={recoveringOrder}
                        className="px-4 py-2 bg-[#22c55e] hover:bg-[#1db252] disabled:opacity-50 text-black font-black text-xs uppercase tracking-wider cursor-pointer shadow-[2px_2px_0px_#000]"
                      >
                        {recoveringOrder ? 'Verifying...' : 'Get Receipt'}
                      </button>
                    </div>
                    {recoverOrderMsg.text && (
                      <div className={`p-2.5 text-[10px] font-bold ${
                        recoverOrderMsg.type === 'error' ? 'text-red-400 bg-red-950/30 border border-red-900/50' : 'text-[#22c55e] bg-[#22c55e]/10 border border-[#22c55e]/20'
                      }`}>
                        {recoverOrderMsg.text}
                      </div>
                    )}
                  </form>
                )}
              </div>
            </div>
          )}
        </main>
      )}

      {currentTab === 'profile' && (
        <main className="flex-1 w-full flex flex-col px-6">
          {authLoading ? (
            <div className="flex-grow flex items-center justify-center py-20">
              <Loader2 className="w-8 h-8 animate-spin text-[#22c55e]" />
            </div>
          ) : !user ? (
            <div className="border border-neutral-900 bg-neutral-950/50 p-6 space-y-6 my-4 animate-in fade-in duration-200">
              {/* Auth Mode Toggle Tabs (Log In vs Sign Up) */}
              {authMode !== 'forgot' && authMode !== 'google_phone' && (
                <div className="flex border-b border-neutral-900 pb-4 justify-center gap-6">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('login');
                      setAuthFormError('');
                      setAuthFormSuccess('');
                    }}
                    className={`text-sm font-black uppercase tracking-wider transition pb-1 border-b-2 cursor-pointer ${
                      authMode === 'login'
                        ? 'text-[#22c55e] border-[#22c55e]'
                        : 'text-neutral-500 border-transparent hover:text-neutral-300'
                    }`}
                  >
                    Log In
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('signup');
                      setAuthFormError('');
                      setAuthFormSuccess('');
                    }}
                    className={`text-sm font-black uppercase tracking-wider transition pb-1 border-b-2 cursor-pointer ${
                      authMode === 'signup'
                        ? 'text-[#22c55e] border-[#22c55e]'
                        : 'text-neutral-500 border-transparent hover:text-neutral-300'
                    }`}
                  >
                    Sign Up
                  </button>
                </div>
              )}

              {authMode === 'google_phone' && (
                <div className="flex justify-between items-center border-b border-neutral-900 pb-4">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('login');
                      setGoogleAuthData(null);
                      setAuthFormError('');
                      setAuthFormSuccess('');
                    }}
                    className="text-xs font-bold uppercase tracking-wider text-neutral-400 flex items-center gap-1 hover:text-white cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" /> Back to Log In
                  </button>
                  <span className="text-xs font-black uppercase text-[#22c55e] tracking-wider">
                    Link Mobile
                  </span>
                </div>
              )}

              {authMode === 'forgot' && (
                <div className="flex justify-between items-center border-b border-neutral-900 pb-4">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('login');
                      setForgotStep('phone');
                      setAuthFormError('');
                      setAuthFormSuccess('');
                    }}
                    className="text-xs font-bold uppercase tracking-wider text-neutral-400 flex items-center gap-1 hover:text-white cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" /> Back to Log In
                  </button>
                  <span className="text-xs font-black uppercase text-[#22c55e] tracking-wider">
                    Forgot Password
                  </span>
                </div>
              )}

              <div className="text-center">
                <h3 className="text-base font-black text-white uppercase tracking-tight">
                  {authMode === 'login' && 'Welcome Back'}
                  {authMode === 'signup' && 'Create Your Account'}
                  {authMode === 'google_phone' && (googleStep === 'phone' ? 'Verify Mobile Number' : 'Enter 6-Digit OTP')}
                  {authMode === 'forgot' && (
                    forgotStep === 'phone' ? 'Reset Password' :
                    forgotStep === 'otp' ? 'Enter Verification Code' :
                    'Set New Password'
                  )}
                </h3>
                <p className="text-[10px] text-neutral-400 mt-1 uppercase font-bold tracking-wider">
                  {authMode === 'login' && 'Enter your phone number and password to log in'}
                  {authMode === 'signup' && 'Register to book slots and manage your passes'}
                  {authMode === 'google_phone' && (
                    googleStep === 'phone' 
                      ? 'Link your mobile number to complete Google registration' 
                      : `Enter the 6-digit verification code sent to +91 ${authPhone}`
                  )}
                  {authMode === 'forgot' && (
                    forgotStep === 'phone' ? 'We will send a 6-digit OTP code to verify your phone' :
                    forgotStep === 'otp' ? `Enter OTP code sent to +91 ${authPhone}` :
                    'Enter your new account password below'
                  )}
                </p>
              </div>

              {authFormError && (
                <div className="border border-red-900/60 bg-red-950/20 p-3 text-red-400 text-xs font-semibold flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-red-500 shrink-0" />
                  <span className="flex-1">{authFormError}</span>
                </div>
              )}

              {authFormSuccess && (
                <div className="border border-[#22c55e]/30 bg-[#22c55e]/10 p-3 text-[#22c55e] text-xs font-semibold flex items-center gap-2">
                  <CheckCircle className="w-4 h-4 text-[#22c55e] shrink-0" />
                  <span className="flex-1">{authFormSuccess}</span>
                </div>
              )}

              {/* LOG IN FORM */}
              {authMode === 'login' && (
                <form onSubmit={handleLogin} className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="block text-[9px] font-bold text-neutral-500 uppercase tracking-wider">Phone Number</label>
                    <div className="relative">
                      <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-neutral-500 text-xs font-bold">+91</span>
                      <input 
                        type="tel" 
                        required
                        value={authPhone}
                        onChange={(e) => setAuthPhone(e.target.value.replace(/\D/g, ''))}
                        placeholder="Enter 10-digit number" 
                        maxLength={10}
                        className="w-full bg-neutral-900 border border-neutral-800 text-white font-bold p-3 pl-10 text-xs focus:border-[#22c55e] focus:outline-none transition"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex justify-between items-center">
                      <label className="block text-[9px] font-bold text-neutral-500 uppercase tracking-wider">Password</label>
                      <button 
                        type="button"
                        onClick={() => {
                          setAuthMode('forgot');
                          setForgotStep('phone');
                          setAuthFormError('');
                          setAuthFormSuccess('');
                        }}
                        className="text-[10px] text-[#22c55e] hover:underline font-bold uppercase tracking-wider cursor-pointer"
                      >
                        Forgot Password?
                      </button>
                    </div>
                    <div className="relative">
                      <input 
                        type={showPassword ? 'text' : 'password'} 
                        required
                        value={authPassword}
                        onChange={(e) => setAuthPassword(e.target.value)}
                        placeholder="Enter your password" 
                        className="w-full bg-neutral-900 border border-neutral-800 text-white font-bold p-3 pr-10 text-xs focus:border-[#22c55e] focus:outline-none transition"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute inset-y-0 right-0 pr-3 flex items-center text-neutral-500 hover:text-white cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <button 
                    type="submit" 
                    disabled={authFormLoading}
                    className="w-full bg-[#22c55e] text-black font-black uppercase text-xs p-4 flex items-center justify-center gap-2 hover:bg-[#1db252] disabled:bg-neutral-850 disabled:text-neutral-500 transition cursor-pointer shadow-[2px_2px_0px_#000]"
                  >
                    {authFormLoading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Logging In...
                      </>
                    ) : (
                      'Log In'
                    )}
                  </button>

                  <div className="relative my-3 flex items-center justify-center">
                    <div className="absolute inset-0 flex items-center">
                      <div className="w-full border-t border-neutral-850"></div>
                    </div>
                    <span className="relative bg-neutral-950 px-3 text-[9px] font-bold text-neutral-500 uppercase tracking-wider">
                      Or continue with
                    </span>
                  </div>

                  <button 
                    type="button"
                    onClick={handleGoogleSignIn}
                    disabled={authFormLoading}
                    className="w-full bg-neutral-900 border border-neutral-800 hover:border-neutral-700 hover:bg-neutral-850 text-white font-bold text-xs p-3.5 flex items-center justify-center gap-3 transition cursor-pointer disabled:opacity-50 shadow-[2px_2px_0px_#000]"
                  >
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24">
                      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                      <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
                      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
                    </svg>
                    Continue with Google
                  </button>

                  <div className="text-center pt-2 border-t border-neutral-900">
                    <p className="text-xs text-neutral-400">
                      Don't have an account?{' '}
                      <button
                        type="button"
                        onClick={() => {
                          setAuthMode('signup');
                          setAuthFormError('');
                          setAuthFormSuccess('');
                        }}
                        className="text-[#22c55e] font-bold underline cursor-pointer"
                      >
                        Sign Up
                      </button>
                    </p>
                  </div>
                </form>
              )}

              {/* SIGN UP FORM */}
              {authMode === 'signup' && (
                <>
                  {signupStep === 'details' && (
                    <form onSubmit={handleSendSignUpOtp} className="space-y-4">
                      <div className="space-y-1.5">
                        <label className="block text-[9px] font-bold text-neutral-500 uppercase tracking-wider">Full Name</label>
                        <input 
                          type="text" 
                          required
                          value={authName}
                          onChange={(e) => setAuthName(e.target.value)}
                          placeholder="John Doe" 
                          className="w-full bg-neutral-900 border border-neutral-800 text-white font-bold p-3 text-xs focus:border-[#22c55e] focus:outline-none transition"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="block text-[9px] font-bold text-neutral-500 uppercase tracking-wider">Phone Number</label>
                        <div className="relative">
                          <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-neutral-500 text-xs font-bold">+91</span>
                          <input 
                            type="tel" 
                            required
                            value={authPhone}
                            onChange={(e) => setAuthPhone(e.target.value.replace(/\D/g, ''))}
                            placeholder="Enter 10-digit number" 
                            maxLength={10}
                            className="w-full bg-neutral-900 border border-neutral-800 text-white font-bold p-3 pl-10 text-xs focus:border-[#22c55e] focus:outline-none transition"
                          />
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <label className="block text-[9px] font-bold text-neutral-500 uppercase tracking-wider">Password <span className="text-[8px] text-neutral-500 font-normal">(Min 8 chars)</span></label>
                        <div className="relative">
                          <input 
                            type={showPassword ? 'text' : 'password'} 
                            required
                            minLength={8}
                            value={authPassword}
                            onChange={(e) => setAuthPassword(e.target.value)}
                            placeholder="Create password (8+ characters)" 
                            className="w-full bg-neutral-900 border border-neutral-800 text-white font-bold p-3 pr-10 text-xs focus:border-[#22c55e] focus:outline-none transition"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword(!showPassword)}
                            className="absolute inset-y-0 right-0 pr-3 flex items-center text-neutral-500 hover:text-white cursor-pointer"
                          >
                            {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <label className="block text-[9px] font-bold text-neutral-500 uppercase tracking-wider">Confirm Password</label>
                        <div className="relative">
                          <input 
                            type={showConfirmPassword ? 'text' : 'password'} 
                            required
                            minLength={8}
                            value={authConfirmPassword}
                            onChange={(e) => setAuthConfirmPassword(e.target.value)}
                            placeholder="Re-enter password to confirm" 
                            className="w-full bg-neutral-900 border border-neutral-800 text-white font-bold p-3 pr-10 text-xs focus:border-[#22c55e] focus:outline-none transition"
                          />
                          <button
                            type="button"
                            onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                            className="absolute inset-y-0 right-0 pr-3 flex items-center text-neutral-500 hover:text-white cursor-pointer"
                          >
                            {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>

                      <div className="flex items-start gap-2 pt-1 pb-2">
                        <input
                          type="checkbox"
                          id="marketingConsentSignup"
                          required
                          className="mt-0.5 w-3 h-3 accent-[#22c55e] shrink-0 cursor-pointer"
                        />
                        <label htmlFor="marketingConsentSignup" className="text-[9px] text-neutral-400 leading-tight cursor-pointer">
                          I consent to receive SMS and Email notifications regarding my bookings, OTPs, and promotional offers.
                        </label>
                      </div>

                      <button 
                        type="submit" 
                        disabled={authFormLoading}
                        className="w-full bg-[#22c55e] text-black font-black uppercase text-xs p-4 flex items-center justify-center gap-2 hover:bg-[#1db252] disabled:bg-neutral-850 disabled:text-neutral-500 transition cursor-pointer shadow-[2px_2px_0px_#000]"
                      >
                        {authFormLoading ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            Checking & Sending OTP...
                          </>
                        ) : (
                          'Verify Phone Number (Send OTP)'
                        )}
                      </button>

                      <div className="relative my-3 flex items-center justify-center">
                        <div className="absolute inset-0 flex items-center">
                          <div className="w-full border-t border-neutral-850"></div>
                        </div>
                        <span className="relative bg-neutral-950 px-3 text-[9px] font-bold text-neutral-500 uppercase tracking-wider">
                          Or continue with
                        </span>
                      </div>

                      <button 
                        type="button"
                        onClick={handleGoogleSignIn}
                        disabled={authFormLoading}
                        className="w-full bg-neutral-900 border border-neutral-800 hover:border-neutral-700 hover:bg-neutral-850 text-white font-bold text-xs p-3.5 flex items-center justify-center gap-3 transition cursor-pointer disabled:opacity-50 shadow-[2px_2px_0px_#000]"
                      >
                        <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24">
                          <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                          <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                          <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
                          <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
                        </svg>
                        Continue with Google
                      </button>

                      <div className="text-center pt-2 border-t border-neutral-900">
                        <p className="text-xs text-neutral-400">
                          Already have an account?{' '}
                          <button
                            type="button"
                            onClick={() => {
                              setAuthMode('login');
                              setAuthFormError('');
                              setAuthFormSuccess('');
                            }}
                            className="text-[#22c55e] font-bold underline cursor-pointer"
                          >
                            Log In
                          </button>
                        </p>
                      </div>
                    </form>
                  )}

                  {signupStep === 'otp' && (
                    <form onSubmit={handleVerifySignUpOtp} className="space-y-4">
                      <div className="space-y-1.5">
                        <label className="block text-[9px] font-bold text-neutral-500 uppercase tracking-wider">6-Digit Verification OTP</label>
                        <input 
                          type="text" 
                          required
                          value={authOtpCode}
                          onChange={(e) => setAuthOtpCode(e.target.value.replace(/\D/g, ''))}
                          placeholder="••••••" 
                          maxLength={6}
                          className="w-full bg-neutral-900 border border-neutral-800 text-white font-bold p-3 text-xs tracking-[0.75em] text-center focus:border-[#22c55e] focus:outline-none transition"
                        />
                      </div>

                      <button 
                        type="submit" 
                        disabled={authFormLoading}
                        className="w-full bg-[#22c55e] text-black font-black uppercase text-xs p-4 flex items-center justify-center gap-2 hover:bg-[#1db252] disabled:bg-neutral-850 disabled:text-neutral-500 transition cursor-pointer shadow-[2px_2px_0px_#000]"
                      >
                        {authFormLoading ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            Verifying & Creating Account...
                          </>
                        ) : (
                          'Verify OTP & Complete Sign Up'
                        )}
                      </button>

                      <div className="text-center pt-2">
                        <button 
                          type="button"
                          onClick={() => {
                            setSignupStep('details');
                            setAuthFormError('');
                            setAuthFormSuccess('');
                          }}
                          className="text-xs text-neutral-400 hover:text-white underline cursor-pointer"
                        >
                          Change Registration Details / Phone
                        </button>
                      </div>
                    </form>
                  )}
                </>
              )}

              {/* FORGOT PASSWORD FLOW */}
              {authMode === 'forgot' && (
                <>
                  {forgotStep === 'phone' && (
                    <form onSubmit={handleSendResetOtp} className="space-y-4">
                      <div className="space-y-1.5">
                        <label className="block text-[9px] font-bold text-neutral-500 uppercase tracking-wider">Registered Phone Number</label>
                        <div className="relative">
                          <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-neutral-500 text-xs font-bold">+91</span>
                          <input 
                            type="tel" 
                            required
                            value={authPhone}
                            onChange={(e) => setAuthPhone(e.target.value.replace(/\D/g, ''))}
                            placeholder="Enter 10-digit number" 
                            maxLength={10}
                            className="w-full bg-neutral-900 border border-neutral-800 text-white font-bold p-3 pl-10 text-xs focus:border-[#22c55e] focus:outline-none transition"
                          />
                        </div>
                      </div>

                      <div className="flex items-start gap-2 pt-1 pb-2">
                        <input
                          type="checkbox"
                          id="marketingConsentGoogle"
                          required
                          className="mt-0.5 w-3 h-3 accent-[#22c55e] shrink-0 cursor-pointer"
                        />
                        <label htmlFor="marketingConsentGoogle" className="text-[9px] text-neutral-400 leading-tight cursor-pointer">
                          I consent to receive SMS and Email notifications regarding my bookings, OTPs, and promotional offers.
                        </label>
                      </div>

                      <button 
                        type="submit" 
                        disabled={authFormLoading}
                        className="w-full bg-[#22c55e] text-black font-black uppercase text-xs p-4 flex items-center justify-center gap-2 hover:bg-[#1db252] disabled:bg-neutral-850 disabled:text-neutral-500 transition cursor-pointer shadow-[2px_2px_0px_#000]"
                      >
                        {authFormLoading ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            Sending OTP...
                          </>
                        ) : (
                          'Send Verification OTP'
                        )}
                      </button>
                    </form>
                  )}

                  {forgotStep === 'otp' && (
                    <form onSubmit={handleVerifyResetOtp} className="space-y-4">
                      <div className="space-y-1.5">
                        <label className="block text-[9px] font-bold text-neutral-500 uppercase tracking-wider">6-Digit OTP Code</label>
                        <input 
                          type="text" 
                          required
                          value={authOtpCode}
                          onChange={(e) => setAuthOtpCode(e.target.value.replace(/\D/g, ''))}
                          placeholder="••••••" 
                          maxLength={6}
                          className="w-full bg-neutral-900 border border-neutral-800 text-white font-bold p-3 text-xs tracking-[0.75em] text-center focus:border-[#22c55e] focus:outline-none transition"
                        />
                      </div>

                      <button 
                        type="submit" 
                        disabled={authFormLoading}
                        className="w-full bg-[#22c55e] text-black font-black uppercase text-xs p-4 flex items-center justify-center gap-2 hover:bg-[#1db252] disabled:bg-neutral-850 disabled:text-neutral-500 transition cursor-pointer shadow-[2px_2px_0px_#000]"
                      >
                        {authFormLoading ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            Verifying OTP...
                          </>
                        ) : (
                          'Verify OTP Code'
                        )}
                      </button>

                      <div className="text-center pt-2">
                        <button 
                          type="button"
                          onClick={() => {
                            setForgotStep('phone');
                            setAuthFormError('');
                            setAuthFormSuccess('');
                          }}
                          className="text-xs text-neutral-400 hover:text-white underline cursor-pointer"
                        >
                          Change Phone Number
                        </button>
                      </div>
                    </form>
                  )}

                  {forgotStep === 'reset' && (
                    <form onSubmit={handleResetPasswordSubmit} className="space-y-4">
                      <div className="space-y-1.5">
                        <label className="block text-[9px] font-bold text-neutral-500 uppercase tracking-wider">New Password <span className="text-[8px] text-neutral-500 font-normal">(Min 8 chars)</span></label>
                        <div className="relative">
                          <input 
                            type={showNewPassword ? 'text' : 'password'} 
                            required
                            minLength={8}
                            value={authNewPassword}
                            onChange={(e) => setAuthNewPassword(e.target.value)}
                            placeholder="Enter new password" 
                            className="w-full bg-neutral-900 border border-neutral-800 text-white font-bold p-3 pr-10 text-xs focus:border-[#22c55e] focus:outline-none transition"
                          />
                          <button
                            type="button"
                            onClick={() => setShowNewPassword(!showNewPassword)}
                            className="absolute inset-y-0 right-0 pr-3 flex items-center text-neutral-500 hover:text-white cursor-pointer"
                          >
                            {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <label className="block text-[9px] font-bold text-neutral-500 uppercase tracking-wider">Confirm New Password</label>
                        <div className="relative">
                          <input 
                            type={showConfirmPassword ? 'text' : 'password'} 
                            required
                            minLength={8}
                            value={authConfirmPassword}
                            onChange={(e) => setAuthConfirmPassword(e.target.value)}
                            placeholder="Confirm new password" 
                            className="w-full bg-neutral-900 border border-neutral-800 text-white font-bold p-3 pr-10 text-xs focus:border-[#22c55e] focus:outline-none transition"
                          />
                          <button
                            type="button"
                            onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                            className="absolute inset-y-0 right-0 pr-3 flex items-center text-neutral-500 hover:text-white cursor-pointer"
                          >
                            {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>

                      <button 
                        type="submit" 
                        disabled={authFormLoading}
                        className="w-full bg-[#22c55e] text-black font-black uppercase text-xs p-4 flex items-center justify-center gap-2 hover:bg-[#1db252] disabled:bg-neutral-850 disabled:text-neutral-500 transition cursor-pointer shadow-[2px_2px_0px_#000]"
                      >
                        {authFormLoading ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            Updating Password...
                          </>
                        ) : (
                          'Reset Password & Log In'
                        )}
                      </button>
                    </form>
                  )}
                </>
              )}

              {/* GOOGLE PHONE VERIFICATION FORM */}
              {authMode === 'google_phone' && (
                <div className="space-y-4">
                  {/* Google Profile Card Header */}
                  <div className="border border-neutral-800 bg-neutral-900/60 p-3.5 flex items-center justify-between">
                    <div className="flex items-center gap-3 min-w-0">
                      {googleAuthData?.googleUser?.picture ? (
                        <img 
                          src={googleAuthData.googleUser.picture} 
                          alt="Google Profile" 
                          className="w-9 h-9 rounded-full border border-neutral-700 object-cover shrink-0" 
                        />
                      ) : (
                        <div className="w-9 h-9 rounded-full bg-blue-500/20 text-blue-400 font-black flex items-center justify-center text-xs shrink-0">
                          G
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-white flex items-center gap-1.5 truncate">
                          <span className="truncate">{googleAuthData?.googleUser?.name || 'Google User'}</span>
                          <CheckCircle className="w-3.5 h-3.5 text-[#22c55e] shrink-0" />
                        </div>
                        <div className="text-[10px] text-neutral-400 font-mono truncate">
                          {googleAuthData?.googleUser?.email}
                        </div>
                      </div>
                    </div>
                    <span className="text-[9px] font-black uppercase tracking-wider text-[#22c55e] bg-[#22c55e]/10 px-2 py-1 border border-[#22c55e]/30 shrink-0">
                      Google Verified
                    </span>
                  </div>

                  {googleStep === 'phone' && (
                    <form onSubmit={handleSendGooglePhoneOtp} className="space-y-4">
                      <div className="space-y-1.5">
                        <label className="block text-[9px] font-bold text-neutral-500 uppercase tracking-wider">Your Full Name</label>
                        <input 
                          type="text" 
                          required
                          value={authName}
                          onChange={(e) => setAuthName(e.target.value)}
                          placeholder="John Doe" 
                          className="w-full bg-neutral-900 border border-neutral-800 text-white font-bold p-3 text-xs focus:border-[#22c55e] focus:outline-none transition"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="block text-[9px] font-bold text-neutral-500 uppercase tracking-wider">Mobile Number (For Booking OTP & SMS)</label>
                        <div className="relative">
                          <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-neutral-500 text-xs font-bold">+91</span>
                          <input 
                            type="tel" 
                            required
                            value={authPhone}
                            onChange={(e) => setAuthPhone(e.target.value.replace(/\D/g, ''))}
                            placeholder="Enter 10-digit number" 
                            maxLength={10}
                            className="w-full bg-neutral-900 border border-neutral-800 text-white font-bold p-3 pl-10 text-xs focus:border-[#22c55e] focus:outline-none transition"
                          />
                        </div>
                      </div>

                      <button 
                        type="submit" 
                        disabled={authFormLoading}
                        className="w-full bg-[#22c55e] text-black font-black uppercase text-xs p-4 flex items-center justify-center gap-2 hover:bg-[#1db252] disabled:bg-neutral-850 disabled:text-neutral-500 transition cursor-pointer shadow-[2px_2px_0px_#000]"
                      >
                        {authFormLoading ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            Sending OTP...
                          </>
                        ) : (
                          'Verify Mobile Number (Send OTP)'
                        )}
                      </button>

                      <div className="text-center pt-2 border-t border-neutral-900">
                        <button
                          type="button"
                          onClick={() => {
                            setAuthMode('login');
                            setGoogleAuthData(null);
                            setAuthFormError('');
                            setAuthFormSuccess('');
                          }}
                          className="text-neutral-400 hover:text-white text-xs font-bold underline cursor-pointer"
                        >
                          Cancel & Back to Log In
                        </button>
                      </div>
                    </form>
                  )}

                  {googleStep === 'otp' && (
                    <form onSubmit={handleVerifyGooglePhoneOtp} className="space-y-4">
                      <div className="space-y-1.5">
                        <label className="block text-[9px] font-bold text-neutral-500 uppercase tracking-wider">6-Digit Verification OTP</label>
                        <input 
                          type="text" 
                          required
                          value={authOtpCode}
                          onChange={(e) => setAuthOtpCode(e.target.value.replace(/\D/g, ''))}
                          placeholder="••••••" 
                          maxLength={6}
                          className="w-full bg-neutral-900 border border-neutral-800 text-white font-bold p-3 text-xs tracking-[0.75em] text-center focus:border-[#22c55e] focus:outline-none transition"
                        />
                      </div>

                      <button 
                        type="submit" 
                        disabled={authFormLoading}
                        className="w-full bg-[#22c55e] text-black font-black uppercase text-xs p-4 flex items-center justify-center gap-2 hover:bg-[#1db252] disabled:bg-neutral-850 disabled:text-neutral-500 transition cursor-pointer shadow-[2px_2px_0px_#000]"
                      >
                        {authFormLoading ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            Verifying & Completing Sign Up...
                          </>
                        ) : (
                          'Verify OTP & Complete Sign Up'
                        )}
                      </button>

                      <div className="flex justify-between items-center pt-2 border-t border-neutral-900">
                        <button
                          type="button"
                          onClick={() => {
                            setGoogleStep('phone');
                            setAuthFormError('');
                            setAuthFormSuccess('');
                          }}
                          className="text-neutral-400 hover:text-white text-xs font-bold underline cursor-pointer"
                        >
                          Change Mobile Number
                        </button>
                        <button
                          type="button"
                          onClick={handleSendGooglePhoneOtp}
                          disabled={authFormLoading}
                          className="text-[#22c55e] hover:underline text-xs font-bold cursor-pointer disabled:opacity-50"
                        >
                          Resend OTP
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}

              <div className="pt-4 border-t border-neutral-900/60 flex justify-center">
                <button 
                  onClick={() => window.open('/admin', '_blank')}
                  className="text-[10px] font-bold uppercase tracking-wider text-neutral-500 hover:text-[#22c55e] transition flex items-center gap-1.5 cursor-pointer"
                >
                  <Lock className="w-3.5 h-3.5" />
                  Access Admin Desk
                </button>
              </div>
            </div>
          ) : profileSub === null ? (
            <div className="space-y-6">
              
              {/* Profile Card Header */}
              <div className="border border-neutral-900 bg-neutral-950/50 p-4 relative flex items-center gap-4">
                <button
                  onClick={handleOpenProfileEdit}
                  className="absolute top-4 right-4 p-1 text-[#22c55e] hover:text-[#1db252] transition"
                  title="Edit Profile Name/Email"
                >
                  <Settings className="w-4.5 h-4.5" />
                </button>

                <div className="w-14 h-14 rounded-full bg-neutral-900 border border-[#22c55e]/30 flex items-center justify-center text-xl font-black text-[#22c55e]">
                  {profile.name ? profile.name.charAt(0).toUpperCase() : 'G'}
                </div>

                <div className="flex-1 min-w-0 pr-6">
                  <h3 className="text-base font-black text-white truncate uppercase tracking-tight">
                    {profile.name}
                  </h3>
                  {profile.phone && (
                    <p className="text-[10px] text-neutral-400 font-semibold mt-0.5 flex items-center gap-1">
                      <Phone className="w-3 h-3 text-[#22c55e]" />
                      {profile.phone}
                    </p>
                  )}
                  {profile.email && (
                    <p className="text-[10px] text-neutral-400 font-semibold mt-0.5 flex items-center gap-1 truncate">
                      <Mail className="w-3 h-3 text-[#22c55e]" />
                      {profile.email}
                    </p>
                  )}
                </div>
              </div>

              {/* Stats Row */}
              <div className="grid grid-cols-2 gap-4">
                <div className="border border-neutral-900 bg-neutral-950/40 p-4 text-left">
                  <span className="text-[9px] uppercase font-bold text-neutral-500 tracking-wider">Bookings</span>
                  <span className="block text-2xl font-black text-white mt-1">{stats.total}</span>
                </div>
                <div className="border border-neutral-900 bg-neutral-950/40 p-4 text-left">
                  <span className="text-[9px] uppercase font-bold text-neutral-500 tracking-wider">Upcoming</span>
                  <span className="block text-2xl font-black text-[#22c55e] mt-1">{stats.upcoming}</span>
                </div>
              </div>

              {/* Menu List - Section 1 */}
              <div>
                <h4 className="text-[9px] font-bold text-neutral-600 uppercase tracking-widest mb-2 px-1">Bookings Board</h4>
                <div className="border border-neutral-900 bg-neutral-950/20 divide-y divide-neutral-900/60">
                  <button 
                    onClick={() => setCurrentTab('passes')}
                    className="w-full p-4 flex items-center justify-between text-left hover:bg-neutral-950/60 transition"
                  >
                    <span className="text-xs font-bold text-neutral-300 flex items-center gap-2">
                      <Clock className="w-4 h-4 text-[#22c55e]" />
                      My Bookings List
                    </span>
                    <ChevronRight className="w-4 h-4 text-neutral-600" />
                  </button>

                </div>
              </div>

              {/* Menu List - Section 2 */}
              <div>
                <h4 className="text-[9px] font-bold text-neutral-600 uppercase tracking-widest mb-2 px-1">Support & Settings</h4>
                <div className="border border-neutral-900 bg-neutral-950/20 divide-y divide-neutral-900/60">
                  <button 
                    onClick={() => setProfileSub('settings')}
                    className="w-full p-4 flex items-center justify-between text-left hover:bg-neutral-950/60 transition"
                  >
                    <span className="text-xs font-bold text-neutral-300 flex items-center gap-2">
                      <Settings className="w-4 h-4 text-[#22c55e]" />
                      Preferences & Language
                    </span>
                    <ChevronRight className="w-4 h-4 text-neutral-600" />
                  </button>
                  <button 
                    onClick={() => setProfileSub('help')}
                    className="w-full p-4 flex items-center justify-between text-left hover:bg-neutral-950/60 transition"
                  >
                    <span className="text-xs font-bold text-neutral-300 flex items-center gap-2">
                      <HelpCircle className="w-4 h-4 text-[#22c55e]" />
                      Help & Support Desk
                    </span>
                    <ChevronRight className="w-4 h-4 text-neutral-600" />
                  </button>
                  <button 
                    onClick={() => setProfileSub('faq')}
                    className="w-full p-4 flex items-center justify-between text-left hover:bg-neutral-950/60 transition"
                  >
                    <span className="text-xs font-bold text-neutral-300 flex items-center gap-2">
                      <MessageSquare className="w-4 h-4 text-[#22c55e]" />
                      FAQ & Policies
                    </span>
                    <ChevronRight className="w-4 h-4 text-neutral-600" />
                  </button>
                  <button 
                    onClick={() => window.open('/admin', '_blank')}
                    className="w-full p-4 flex items-center justify-between text-left hover:bg-neutral-950/60 transition cursor-pointer"
                  >
                    <span className="text-xs font-bold text-neutral-300 flex items-center gap-2">
                      <Lock className="w-4 h-4 text-neutral-500" />
                      Admin Control Desk
                    </span>
                    <ChevronRight className="w-4 h-4 text-neutral-600" />
                  </button>
                </div>
              </div>

              {/* Menu List - Section 3 */}
              <div>
                <h4 className="text-[9px] font-bold text-neutral-600 uppercase tracking-widest mb-2 px-1">Incentives</h4>
                <div className="border border-neutral-900 bg-neutral-950/20 divide-y divide-neutral-900/60">
                  <button 
                    onClick={() => setProfileSub('invite')}
                    className="w-full p-4 flex items-center justify-between text-left hover:bg-neutral-950/60 transition"
                  >
                    <span className="text-xs font-bold text-neutral-300 flex items-center gap-2">
                      <Share2 className="w-4 h-4 text-[#22c55e]" />
                      Invite a Friend
                    </span>
                    <ChevronRight className="w-4 h-4 text-neutral-600" />
                  </button>
                  <button 
                    onClick={() => setProfileSub('rate')}
                    className="w-full p-4 flex items-center justify-between text-left hover:bg-neutral-950/60 transition"
                  >
                    <span className="text-xs font-bold text-neutral-300 flex items-center gap-2">
                      <Star className="w-4 h-4 text-[#22c55e]" />
                      Rate Our Application
                    </span>
                    <ChevronRight className="w-4 h-4 text-neutral-600" />
                  </button>
                </div>
              </div>

              {/* Sign Out Button */}
              <div className="pt-2">
                <button 
                  onClick={handleSignOut}
                  className="w-full border border-red-950 bg-red-950/25 hover:bg-red-950/40 text-red-400 font-bold text-xs p-4 flex items-center justify-center gap-2 transition cursor-pointer"
                >
                  <XCircle className="w-4 h-4 text-red-500" />
                  Sign Out of Account
                </button>
              </div>

            </div>
          ) : null}

          {/* B. PROFILE EDIT PAGE */}
          {profileSub === 'edit' && (
            <div className="animate-in fade-in duration-200">
              <button 
                onClick={() => setProfileSub(null)}
                className="text-xs font-bold uppercase tracking-wider text-neutral-400 mb-6 flex items-center gap-1 hover:text-white"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Back to Dashboard
              </button>

              <h3 className="text-base font-black text-white uppercase mb-5">Edit Profile</h3>

              <form onSubmit={handleProfileSave} className="space-y-4">
                <div>
                  <label className="text-[9px] font-bold text-neutral-500 uppercase tracking-widest block mb-1.5">
                    Player Name
                  </label>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-neutral-600">
                      <User className="w-4 h-4" />
                    </span>
                    <input
                      type="text"
                      required
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      className="w-full bg-[#070707] border border-neutral-900 rounded-none py-3 pl-10 pr-4 text-xs text-white placeholder-neutral-700 focus:outline-none focus:border-[#22c55e] transition"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-[9px] font-bold text-neutral-500 uppercase tracking-widest block mb-1.5">
                    Email Address <span className="text-[8px] text-neutral-600 font-normal">(Optional)</span>
                  </label>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-neutral-600">
                      <Mail className="w-4 h-4" />
                    </span>
                    <input
                      type="email"
                      value={editEmail}
                      onChange={(e) => setEditEmail(e.target.value)}
                      placeholder="name@example.com"
                      className="w-full bg-[#070707] border border-neutral-900 rounded-none py-3 pl-10 pr-4 text-xs text-white placeholder-neutral-700 focus:outline-none focus:border-[#22c55e] transition"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-[9px] font-bold text-neutral-600 uppercase tracking-widest block mb-1.5">
                    Phone Number
                  </label>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-neutral-600">
                      <Lock className="w-4 h-4" />
                    </span>
                    <input
                      type="text"
                      disabled
                      value={profile.phone}
                      className="w-full bg-neutral-950 border border-neutral-900 rounded-none py-3 pl-10 pr-4 text-xs text-neutral-500 cursor-not-allowed select-none"
                    />
                  </div>
                  <span className="text-[8px] text-neutral-600 block mt-1">Phone number is locked (linked to OTP login profile).</span>
                </div>

                <div className="flex gap-3 pt-3">
                  <button
                    type="button"
                    onClick={() => setProfileSub(null)}
                    className="flex-1 py-3 border border-neutral-900 text-neutral-500 hover:text-white font-bold text-xs uppercase tracking-wider rounded-none"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="flex-1 py-3 bg-[#22c55e] text-black font-extrabold text-xs uppercase tracking-wider rounded-none shadow-[2px_2px_0px_#000] hover:bg-[#1db252] transition"
                  >
                    Save Edits
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* C. FAQ SUB-SCREEN */}
          {profileSub === 'faq' && (
            <div className="animate-in fade-in duration-200">
              <button 
                onClick={() => setProfileSub(null)}
                className="text-xs font-bold uppercase tracking-wider text-neutral-400 mb-6 flex items-center gap-1 hover:text-white"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Back to Dashboard
              </button>

              <h3 className="text-base font-black text-white uppercase mb-4">Frequently Asked Questions</h3>

              <div className="space-y-3">
                {[
                  {
                    q: "What is the cancellation policy?",
                    a: "All bookings are final. Advance payments are non-refundable once a slot is confirmed."
                  },
                  {
                    q: "What payment methods do you accept?",
                    a: "We accept all major UPI applications (GPay, PhonePe, Paytm), net banking, and direct debit/credit cards at the turf counter."
                  },
                  {
                    q: "Is the turf open during rain?",
                    a: "Yes! Our high-grade artificial turf has an advanced drainage system and remains fully open and playable during light and moderate rainfall."
                  }
                ].map((item, idx) => {
                  const isOpen = openFaqIdx === idx;
                  return (
                    <div key={idx} className="border border-neutral-900 bg-neutral-950/20">
                      <button
                        onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                        className="w-full p-4 flex justify-between items-center text-left text-xs font-bold text-neutral-300 hover:text-white transition"
                      >
                        <span>{item.q}</span>
                        <ChevronRight className={`w-4 h-4 text-neutral-600 transition-transform ${isOpen ? 'rotate-90 text-[#22c55e]' : ''}`} />
                      </button>
                      {isOpen && (
                        <div className="p-4 pt-0 text-[10px] leading-relaxed text-neutral-500 border-t border-neutral-900/60">
                          {item.a}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* D. HELP & SUPPORT SUB-SCREEN */}
          {profileSub === 'help' && (
            <div className="animate-in fade-in duration-200">
              <button 
                onClick={() => setProfileSub(null)}
                className="text-xs font-bold uppercase tracking-wider text-neutral-400 mb-6 flex items-center gap-1 hover:text-white"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Back to Dashboard
              </button>

              <h3 className="text-base font-black text-white uppercase mb-2">Help & Support</h3>
              <p className="text-[10px] text-neutral-500 mb-6">Need support? Contact the turf management directly or leave a message below.</p>

              <div className="grid grid-cols-2 gap-4 mb-6">
                <a
                  href="https://wa.me/918078326241?text=Hello%20Golden%20Arm%20Turf%20support"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="p-4 border border-neutral-900 bg-neutral-950/40 text-center flex flex-col items-center hover:border-[#22c55e] transition"
                >
                  <MessageSquare className="w-6 h-6 text-[#22c55e] mb-2" />
                  <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-300">WhatsApp Help</span>
                  <span className="text-[8px] text-neutral-600 mt-1">Instant Response</span>
                </a>
                <a
                  href="tel:+918078326241"
                  className="p-4 border border-neutral-900 bg-neutral-950/40 text-center flex flex-col items-center hover:border-[#22c55e] transition"
                >
                  <Phone className="w-6 h-6 text-[#22c55e] mb-2" />
                  <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-300">Call Counter</span>
                  <span className="text-[8px] text-neutral-600 mt-1">Direct Helpline</span>
                </a>
              </div>

              <div className="border border-neutral-900 p-5 bg-neutral-950/20">
                <h4 className="text-xs font-bold text-neutral-300 uppercase mb-4">Send a Support Message</h4>
                {supportSuccess && (
                  <div className="p-3 mb-4 border border-[#22c55e]/20 bg-[#22c55e]/10 text-[10px] text-[#22c55e] font-bold">
                    {supportSuccess}
                  </div>
                )}
                <form onSubmit={handleSupportSubmit} className="space-y-4">
                  <div>
                    <label className="text-[8px] font-bold text-neutral-500 uppercase tracking-widest block mb-1">
                      Your Issue or Inquiry
                    </label>
                    <textarea
                      required
                      rows="4"
                      value={supportMessage}
                      onChange={(e) => setSupportMessage(e.target.value)}
                      placeholder="Type your message here..."
                      className="w-full bg-[#070707] border border-neutral-900 rounded-none p-3 text-xs text-white placeholder-neutral-700 focus:outline-none focus:border-[#22c55e] transition"
                    ></textarea>
                  </div>
                  <button
                    type="submit"
                    className="w-full py-3 bg-[#22c55e] text-black font-extrabold text-xs uppercase tracking-wider rounded-none shadow-[2px_2px_0px_#000] hover:bg-[#1db252] transition"
                  >
                    Submit Ticket
                  </button>
                </form>
              </div>
            </div>
          )}

          {/* E. SETTINGS SUB-SCREEN */}
          {profileSub === 'settings' && (
            <div className="animate-in fade-in duration-200">
              <button 
                onClick={() => setProfileSub(null)}
                className="text-xs font-bold uppercase tracking-wider text-neutral-400 mb-6 flex items-center gap-1 hover:text-white"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Back to Dashboard
              </button>

              <h3 className="text-base font-black text-white uppercase mb-5">App Settings</h3>

              <div className="space-y-5">
                <div>
                  <h4 className="text-[9px] font-bold text-neutral-600 uppercase tracking-widest mb-2.5 px-1">Notification Preferences</h4>
                  <div className="border border-neutral-900 bg-neutral-950/20 divide-y divide-neutral-900/60 p-1">
                    <div className="p-3.5 flex justify-between items-center">
                      <div>
                        <span className="text-xs font-bold text-neutral-300 block">SMS Alerts</span>
                        <span className="text-[8px] text-neutral-600">Receive booking confirmations via SMS</span>
                      </div>
                      <input 
                        type="checkbox" 
                        checked={settingsSMS} 
                        onChange={() => setSettingsSMS(!settingsSMS)}
                        className="w-4 h-4 accent-[#22c55e] bg-neutral-950 border-neutral-900 cursor-pointer"
                      />
                    </div>
                    <div className="p-3.5 flex justify-between items-center">
                      <div>
                        <span className="text-xs font-bold text-neutral-300 block">WhatsApp Messages</span>
                        <span className="text-[8px] text-neutral-600">Send vouchers directly to WhatsApp</span>
                      </div>
                      <input 
                        type="checkbox" 
                        checked={settingsWA} 
                        onChange={() => setSettingsWA(!settingsWA)}
                        className="w-4 h-4 accent-[#22c55e] bg-neutral-950 border-neutral-900 cursor-pointer"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <label className="text-[9px] font-bold text-neutral-600 uppercase tracking-widest block mb-2 px-1">
                    Application Language
                  </label>
                  <select
                    value={settingsLang}
                    onChange={(e) => setSettingsLang(e.target.value)}
                    className="w-full bg-neutral-950 border border-neutral-900 rounded-none p-3 text-xs text-white focus:outline-none focus:border-[#22c55e]"
                  >
                    <option value="english">English</option>
                    <option value="malayalam">മലയാളം (Malayalam)</option>
                  </select>
                </div>

                <div className="border-t border-neutral-900 pt-5 space-y-4">
                  <div>
                    <h4 className="text-[9px] font-bold text-neutral-600 uppercase tracking-widest mb-2 px-1">Linked Account</h4>
                    <div className="border border-neutral-900 bg-neutral-950/20 p-4">
                      <span className="text-[9px] text-neutral-500 uppercase block font-bold">Linked Phone Number</span>
                      <span className="text-xs font-bold text-white mt-1 block">{profile.phone || user?.phone || 'Guest'}</span>
                    </div>
                  </div>

                  <div className="border border-neutral-900 bg-neutral-950/40 p-4 space-y-2">
                    <span className="text-[9px] font-bold text-neutral-400 uppercase tracking-wider block">Privacy &amp; Data Rights (DPDP Act, 2023)</span>
                    <p className="text-[10px] text-neutral-500 leading-normal">
                      Under India's DPDP Act, 2023, you have the right to review, correct, or request complete erasure of your personal account data.
                    </p>
                    <a
                      href="mailto:ratheeshpacheni@gmail.com?subject=DPDP%20Account%20Erasure%20Request"
                      className="inline-block text-[10px] font-bold text-[#22c55e] hover:underline uppercase tracking-wider"
                    >
                      Request Account &amp; Data Deletion &rarr;
                    </a>
                  </div>
                </div>

                <button
                  onClick={() => {
                    if (confirm('Confirm log out from current profile? (This clears local storage settings)')) {
                      localStorage.clear();
                      window.location.reload();
                    }
                  }}
                  className="w-full py-4 border border-red-500 text-red-500 font-bold text-xs uppercase tracking-wider rounded-none hover:bg-red-500/5 transition mt-6 cursor-pointer"
                >
                  Log Out Profile
                </button>
              </div>
            </div>
          )}

          {/* G. INVITE A FRIEND */}
          {profileSub === 'invite' && (
            <div className="animate-in fade-in duration-200">
              <button 
                onClick={() => setProfileSub(null)}
                className="text-xs font-bold uppercase tracking-wider text-neutral-400 mb-6 flex items-center gap-1 hover:text-white"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Back to Dashboard
              </button>

              <h3 className="text-base font-black text-white uppercase mb-2">Invite a Friend</h3>
              <p className="text-[10px] text-neutral-500 mb-6">Invite friends to play and book at Golden Arm Turf.</p>

              <div className="border border-neutral-900 bg-neutral-950/20 p-5 text-center flex flex-col items-center">
                <Share2 className="w-10 h-10 text-[#22c55e] mb-3" />
                <h4 className="text-xs font-bold text-white uppercase mb-1">Referral Invitation</h4>
                <p className="text-[10px] text-neutral-500 mb-5 max-w-[220px]">
                  Copy the referral link below and send it to your football group.
                </p>

                <div className="w-full bg-[#070707] border border-neutral-900 p-3 text-[10px] font-mono text-neutral-400 text-left select-all mb-4 break-all">
                  Hey! Play at Golden Arm Turf. Book slots here: http://localhost:5173/
                </div>

                <button
                  onClick={handleInviteCopy}
                  className="w-full py-3 bg-[#22c55e] text-black font-extrabold text-xs uppercase tracking-wider rounded-none shadow-[2px_2px_0px_#000]"
                >
                  {inviteCopied ? 'Link Copied!' : 'Copy Referral Message'}
                </button>
              </div>
            </div>
          )}

          {/* H. RATE OUR APP */}
          {profileSub === 'rate' && (
            <div className="animate-in fade-in duration-200">
              <button 
                onClick={() => setProfileSub(null)}
                className="text-xs font-bold uppercase tracking-wider text-neutral-400 mb-6 flex items-center gap-1 hover:text-white"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Back to Dashboard
              </button>

              <h3 className="text-base font-black text-white uppercase mb-2">Rate Us</h3>
              <p className="text-[10px] text-neutral-500 mb-6">Your feedback helps us provide a better playing experience.</p>

              <div className="border border-neutral-900 p-5 bg-neutral-950/20">
                {ratingSubmitted ? (
                  <div className="py-8 text-center flex flex-col items-center">
                    <CheckCircle className="w-12 h-12 text-[#22c55e] mb-3" />
                    <h4 className="text-xs font-bold text-white uppercase mb-1">Thank you!</h4>
                    <p className="text-[10px] text-neutral-500">Your feedback has been submitted successfully.</p>
                  </div>
                ) : (
                  <form onSubmit={handleRatingSubmit} className="space-y-5">
                    <div>
                      <label className="text-[9px] font-bold text-neutral-500 uppercase tracking-widest block mb-2 px-1">
                        Select Rating
                      </label>
                      <div className="flex gap-2">
                        {[1, 2, 3, 4, 5].map((star) => (
                          <button
                            key={star}
                            type="button"
                            onClick={() => setRatingVal(star)}
                            className="p-1 hover:scale-110 transition"
                          >
                            <Star className={`w-8 h-8 ${star <= ratingVal ? 'text-[#22c55e] fill-[#22c55e]' : 'text-neutral-700'}`} />
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="text-[8px] font-bold text-neutral-500 uppercase tracking-widest block mb-1">
                        Review / Suggestions
                      </label>
                      <textarea
                        rows="3"
                        value={ratingFeedback}
                        onChange={(e) => setRatingFeedback(e.target.value)}
                        placeholder="Tell us what you think..."
                        className="w-full bg-[#070707] border border-neutral-900 rounded-none p-3 text-xs text-white placeholder-neutral-700 focus:outline-none focus:border-[#22c55e] transition"
                      ></textarea>
                    </div>

                    <button
                      type="submit"
                      className="w-full py-3 bg-[#22c55e] text-black font-extrabold text-xs uppercase tracking-wider rounded-none shadow-[2px_2px_0px_#000] hover:bg-[#1db252] transition"
                    >
                      Submit Feedback
                    </button>
                  </form>
                )}
              </div>
            </div>
          )}

        </main>
      )}

      {/* 5. DEDICATED CONTACT US PAGE */}
      {currentTab === 'contact' && (
        <main className="flex-1 w-full flex flex-col px-6 max-w-4xl mx-auto py-6 animate-in fade-in duration-200">
          {/* Breadcrumb / Back Navigation */}
          <div className="flex items-center justify-between mb-6">
            <button
              onClick={() => {
                setCurrentTab('home');
                window.history.pushState({}, '', '/');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="text-xs font-bold uppercase tracking-wider text-neutral-400 hover:text-white flex items-center gap-1.5 transition cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" /> Back to Home
            </button>
            <span className="text-[10px] font-mono text-[#22c55e] border border-[#22c55e]/30 bg-[#22c55e]/10 px-2.5 py-1 uppercase tracking-widest font-bold">
              Official Contact
            </span>
          </div>

          {/* Heading */}
          <div className="mb-8">
            <span className="text-xs font-bold uppercase tracking-widest text-[#22c55e] block mb-1">
              Customer Support &amp; Facility Inquiries
            </span>
            <h1 className="text-2xl md:text-3xl font-black text-white uppercase tracking-tight">
              Contact Us
            </h1>
            <p className="text-xs text-neutral-400 mt-2 max-w-2xl leading-relaxed">
              Have questions regarding slot bookings, tournament scheduling, payment confirmations, or venue policies? Reach out directly to our customer care or visit our sports complex.
            </p>
          </div>

          {/* Contact Details Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-8">
            
            {/* Customer Care Card */}
            <div className="p-5 bg-neutral-950 border border-neutral-800 space-y-2">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-none bg-[#22c55e]/10 border border-[#22c55e]/30 flex items-center justify-center text-[#22c55e] shrink-0">
                  <Phone className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-[10px] font-bold text-neutral-500 uppercase tracking-widest block">
                    Customer Care &amp; Support
                  </span>
                  <a
                    href="tel:8078326241"
                    className="text-lg font-black text-[#22c55e] hover:underline font-mono"
                  >
                    80783 26241
                  </a>
                </div>
              </div>
              <p className="text-[11px] text-neutral-400 leading-relaxed pt-1">
                Direct customer care telephone support for immediate slot assistance, booking confirmations, and inquiries.
              </p>
            </div>

            {/* Email Support Card */}
            <div className="p-5 bg-neutral-950 border border-neutral-800 space-y-2">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-none bg-[#22c55e]/10 border border-[#22c55e]/30 flex items-center justify-center text-[#22c55e] shrink-0">
                  <Mail className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <span className="text-[10px] font-bold text-neutral-500 uppercase tracking-widest block">
                    Email Support
                  </span>
                  <a
                    href="mailto:kevinmanu2777@gmail.com"
                    className="text-sm md:text-base font-bold text-[#22c55e] hover:underline font-mono truncate block"
                  >
                    kevinmanu2777@gmail.com
                  </a>
                </div>
              </div>
              <p className="text-[11px] text-neutral-400 leading-relaxed pt-1">
                Official email address for customer support, booking vouchers, receipts, and grievance redressal.
              </p>
            </div>

            {/* Turf Venue Location Card */}
            <div className="p-5 bg-neutral-950 border border-neutral-800 space-y-2">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-none bg-[#22c55e]/10 border border-[#22c55e]/30 flex items-center justify-center text-[#22c55e] shrink-0">
                  <MapPin className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-[10px] font-bold text-neutral-500 uppercase tracking-widest block">
                    Physical Facility &amp; Address
                  </span>
                  <h4 className="text-sm font-bold text-white uppercase">
                    GOLDEN ARM SPORTS TURF
                  </h4>
                </div>
              </div>
              <p className="text-[11px] text-neutral-400 leading-relaxed">
                Sports City Complex, Alakode, Kannur, Kerala – 670571
              </p>
              <div className="pt-2">
                <a
                  href="https://maps.google.com/?q=Sports+City+Complex+Alakode+Kannur"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-[#22c55e] hover:underline uppercase tracking-wider"
                >
                  View Location on Map &rarr;
                </a>
              </div>
            </div>

            {/* Enterprise & Operating Hours Card */}
            <div className="p-5 bg-neutral-950 border border-neutral-800 space-y-2">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-none bg-[#22c55e]/10 border border-[#22c55e]/30 flex items-center justify-center text-[#22c55e] shrink-0">
                  <Clock className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-[10px] font-bold text-neutral-500 uppercase tracking-widest block">
                    Operating Schedule
                  </span>
                  <h4 className="text-sm font-bold text-white uppercase">
                    {is24Hours ? '24 Hours / 7 Days a week' : 'Daily Operations'}
                  </h4>
                </div>
              </div>
              <p className="text-[11px] text-neutral-400 leading-relaxed">
                {is24Hours ? 'Open 24 hours daily with high-mast floodlights.' : `${formatTime12h(publicSettings.operating_hours_start)} – ${formatTime12h(publicSettings.operating_hours_end)} Daily`}
              </p>
              <p className="text-[10px] text-neutral-500 font-mono">
                NIC Activity: 93110 – Operation of sports facilities
              </p>
            </div>

          </div>

          {/* Quick Action Box */}
          <div className="bg-neutral-950 border border-neutral-800 p-6 flex flex-col sm:flex-row items-center justify-between gap-4 mb-8">
            <div>
              <h4 className="text-sm font-bold text-white uppercase">
                Ready to play at Golden Arm?
              </h4>
              <p className="text-[11px] text-neutral-400 mt-1">
                Check real-time slot availability, advance pricing, and reserve online instantly.
              </p>
            </div>
            <div className="flex gap-3 w-full sm:w-auto">
              <a
                href="tel:8078326241"
                className="flex-1 sm:flex-none px-4 py-2.5 border border-[#22c55e] text-[#22c55e] hover:bg-[#22c55e]/10 text-xs font-bold uppercase tracking-wider text-center transition"
              >
                Call Customer Care
              </a>
              <button
                onClick={() => {
                  setCurrentTab('book');
                  window.history.pushState({}, '', '/book');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="flex-1 sm:flex-none px-5 py-2.5 bg-[#22c55e] text-black hover:bg-[#1db252] text-xs font-black uppercase tracking-wider text-center transition cursor-pointer"
              >
                Book a Slot &rarr;
              </button>
            </div>
          </div>

        </main>
      )}

      {/* --- PUBLIC FOOTER (VISIBLE ON ALL PUBLIC PAGES) --- */}
      <footer className="w-full bg-neutral-950 border-t border-neutral-900 py-10 px-6 md:px-16 pb-28 md:pb-12 mt-auto">
        <div className="md:max-w-7xl md:mx-auto grid grid-cols-1 md:grid-cols-4 gap-8">
          
          <div className="md:col-span-2 space-y-3">
            <div className="flex items-center gap-2">
              <span className="text-lg font-black text-white tracking-wider uppercase">GOLDEN ARM</span>
              <span className="bg-[#22c55e]/20 text-[#22c55e] border border-[#22c55e]/40 px-2 py-0.5 text-[8px] font-bold uppercase tracking-widest">
                Sports Turf
              </span>
            </div>
            <p className="text-neutral-400 text-[10px] md:text-xs leading-relaxed max-w-md">
              Golden Arm Turf Pitch at Sports City Complex, Alakode. Premium 5-a-side artificial sports surface for football &amp; cricket. Open daily with stadium floodlights and instant online booking.
            </p>
            <div className="text-[10px] text-neutral-500 font-medium">
              <span className="block text-white font-bold">Location &amp; Address:</span>
              Sports City Complex, Alakode, Kannur, Kerala – 670571
            </div>
          </div>

          <div>
            <h5 className="text-[10px] font-bold text-neutral-400 uppercase tracking-widest mb-3">
              Quick Navigation
            </h5>
            <ul className="space-y-2 text-xs font-bold text-neutral-400">
              <li>
                <a 
                  href="/"
                  onClick={(e) => { 
                    e.preventDefault();
                    setCurrentTab('home'); 
                    setProfileSub(null); 
                    window.history.pushState({}, '', '/'); 
                    window.scrollTo({ top: 0, behavior: 'smooth' }); 
                  }} 
                  className="hover:text-[#22c55e] transition cursor-pointer"
                >
                  Home
                </a>
              </li>
              <li>
                <a 
                  href="/book"
                  onClick={(e) => { 
                    e.preventDefault();
                    setCurrentTab('book'); 
                    window.history.pushState({}, '', '/book'); 
                    window.scrollTo({ top: 0, behavior: 'smooth' }); 
                  }} 
                  className="hover:text-[#22c55e] transition cursor-pointer"
                >
                  Book a Slot
                </a>
              </li>
              <li>
                <button 
                  type="button" 
                  onClick={() => setActivePolicyModal('about')} 
                  className="hover:text-[#22c55e] transition cursor-pointer"
                >
                  About Us
                </button>
              </li>
              <li>
                <a 
                  href="/contact"
                  onClick={(e) => { 
                    e.preventDefault();
                    setCurrentTab('contact'); 
                    window.history.pushState({}, '', '/contact'); 
                    window.scrollTo({ top: 0, behavior: 'smooth' }); 
                  }} 
                  className="hover:text-[#22c55e] transition cursor-pointer"
                >
                  Contact Us
                </a>
              </li>
            </ul>
          </div>

          <div>
            <h5 className="text-[10px] font-bold text-neutral-400 uppercase tracking-widest mb-3">
              Legal &amp; Policies
            </h5>
            <ul className="space-y-2 text-xs font-bold text-neutral-400">
              <li>
                <button 
                  type="button" 
                  onClick={() => setActivePolicyModal('terms')} 
                  className="hover:text-[#22c55e] transition cursor-pointer"
                >
                  Terms &amp; Conditions
                </button>
              </li>
              <li>
                <button 
                  type="button" 
                  onClick={() => setActivePolicyModal('privacy')} 
                  className="hover:text-[#22c55e] transition cursor-pointer"
                >
                  Privacy Policy
                </button>
              </li>
              <li>
                <button 
                  type="button" 
                  onClick={() => setActivePolicyModal('cancellation')} 
                  className="hover:text-[#22c55e] transition cursor-pointer"
                >
                  Cancellation &amp; Refund Policy
                </button>
              </li>
            </ul>
          </div>

        </div>

        {/* PAYMENT GATEWAY & REGULATORY VERIFICATION FOOTER TEXT */}
        <div className="md:max-w-7xl md:mx-auto border-t border-neutral-900 mt-8 pt-6 text-center text-xs text-neutral-400">
          <p className="font-semibold text-neutral-300">Website Owned by KEVIN MANU</p>
          <p className="mt-1">
            Email:{' '}
            <a href="mailto:kevinmanu2777@gmail.com" className="text-[#22c55e] hover:underline font-mono">
              kevinmanu2777@gmail.com
            </a>
          </p>
          <p className="mt-1">
            Customer Care:{' '}
            <a href="tel:8078326241" className="text-[#22c55e] hover:underline font-mono">
              80783 26241
            </a>
          </p>
        </div>

        <div className="md:max-w-7xl md:mx-auto border-t border-neutral-900 mt-6 pt-4 flex flex-col md:flex-row justify-between items-center text-[10px] text-neutral-600 font-bold gap-2">
          <div>
            &copy; {new Date().getFullYear()} GOLDEN ARM. All rights reserved. NIC 93110 – Operation of sports facilities.
          </div>
          <div className="text-neutral-500">
            Sports City Complex, Alakode, Kannur, Kerala – 670571
          </div>
        </div>
      </footer>

      {/* --- FIXED BOTTOM NAVIGATION BAR --- */}
      <div className="fixed bottom-0 left-0 right-0 z-40 flex justify-center pb-2 pointer-events-none">
        <div className="pointer-events-auto">
          <Suspense fallback={null}>
            <Dock 
              items={[
                { 
                  icon: <Clock className={`w-5 h-5 ${currentTab === 'home' ? 'text-[#22c55e]' : 'text-neutral-400'}`} />, 
                  label: 'Home', 
                  className: currentTab === 'home' ? 'active-tab' : '',
                  onClick: () => { setCurrentTab('home'); setProfileSub(null); setConfirmedBooking(null); } 
                },
                { 
                  icon: <Calendar className={`w-5 h-5 ${currentTab === 'book' ? 'text-[#22c55e]' : 'text-neutral-400'}`} />, 
                  label: 'Book', 
                  className: currentTab === 'book' ? 'active-tab' : '',
                  onClick: () => { setCurrentTab('book'); setProfileSub(null); setConfirmedBooking(null); } 
                },
                { 
                  icon: <History className={`w-5 h-5 ${currentTab === 'passes' ? 'text-[#22c55e]' : 'text-neutral-400'}`} />, 
                  label: 'Passes', 
                  className: currentTab === 'passes' ? 'active-tab' : '',
                  onClick: () => { setCurrentTab('passes'); setProfileSub(null); } 
                },
                { 
                  icon: <User className={`w-5 h-5 ${currentTab === 'profile' ? 'text-[#22c55e]' : 'text-neutral-400'}`} />, 
                  label: 'Profile', 
                  className: currentTab === 'profile' ? 'active-tab' : '',
                  onClick: () => { setCurrentTab('profile'); setProfileSub(null); setConfirmedBooking(null); } 
                },
              ]}
              panelHeight={64}
              baseItemSize={46}
              magnification={64}
            />
          </Suspense>
        </div>
      </div>

      {/* --- PHOTO LIGHTBOX PORTAL OVERLAY --- */}
      {lightboxOpen && (
        <div className="fixed inset-0 z-50 bg-black/95 flex flex-col justify-between p-6 animate-in fade-in duration-200">
          <div className="flex justify-between items-center w-full max-w-md mx-auto">
            <span className="text-[10px] font-bold uppercase tracking-widest text-[#22c55e]">
              Image {lightboxIndex + 1} of {galleryImages.length}
            </span>
            <button 
              onClick={() => setLightboxOpen(false)}
              className="p-2 border border-neutral-800 text-neutral-400 hover:text-white hover:border-neutral-600 transition"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="relative flex-grow flex items-center justify-center w-full max-w-md mx-auto">
            <button
              onClick={handleLightboxPrev}
              className="absolute left-0 p-3 bg-neutral-950/80 border border-neutral-900 text-neutral-400 hover:text-white rounded-none hover:border-neutral-700 transition z-10"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>

            <img 
              src={galleryImages[lightboxIndex].src} 
              alt={galleryImages[lightboxIndex].caption} 
              className="max-w-full max-h-[60vh] object-contain border border-neutral-900"
            />

            <button
              onClick={handleLightboxNext}
              className="absolute right-0 p-3 bg-neutral-950/80 border border-neutral-900 text-neutral-400 hover:text-white rounded-none hover:border-neutral-700 transition z-10"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>

          <div className="text-center w-full max-w-md mx-auto pb-4">
            <p className="text-xs font-bold text-white uppercase tracking-wider">
              {galleryImages[lightboxIndex].caption}
            </p>
            <span className="text-[9px] text-neutral-600 uppercase tracking-widest font-bold mt-1 block">
              Golden Arm Turf • Alakode
            </span>
          </div>
        </div>
      )}

      {/* --- POLICY / LEGAL MODAL OVERLAY --- */}
      {activePolicyModal && (
        <div className="fixed inset-0 z-50 bg-black/90 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-200">
          <button type="button" aria-label="Close modal" tabIndex={-1} className="absolute inset-0 cursor-default" onClick={() => setActivePolicyModal(null)}></button>
          <div className="relative z-10 w-full max-w-2xl bg-neutral-950 border border-neutral-800 p-6 md:p-8 max-h-[85vh] overflow-y-auto no-scrollbar shadow-2xl">
            <div className="flex items-center justify-between border-b border-neutral-900 pb-4 mb-6">
              <div>
                <span className="text-[9px] font-bold text-[#22c55e] uppercase tracking-widest block">
                  GOLDEN ARM • Business Information
                </span>
                <h3 className="text-lg md:text-xl font-black text-white uppercase tracking-tight mt-0.5">
                  {activePolicyModal === 'about' && 'About Golden Arm Sports Turf'}
                  {activePolicyModal === 'contact' && 'Contact Us'}
                  {activePolicyModal === 'terms' && 'Terms & Conditions'}
                  {activePolicyModal === 'privacy' && 'Privacy Policy'}
                  {activePolicyModal === 'cancellation' && 'Cancellation & Refund Policy'}
                </h3>
              </div>
              <button 
                onClick={() => setActivePolicyModal(null)}
                className="p-2 border border-neutral-800 text-neutral-400 hover:text-white hover:border-neutral-600 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4 text-xs text-neutral-300 leading-relaxed">
              {activePolicyModal === 'about' && (
                <>
                  <p>
                    <strong className="text-white">GOLDEN ARM</strong> is a premium sports turf facility operating at Sports City Complex, Alakode, Kannur, Kerala – 670571.
                  </p>
                  <p>
                    <strong>Business Classification:</strong> NIC Activity 93110 – Operation of sports facilities. Registered Enterprise Name: GOLDEN ARM.
                  </p>
                  <p>
                    Our facility features high-grade shock-absorbent artificial grass turf, high-mast floodlights for evening and night play, clean amenities, changing rooms, and on-site parking for players.
                  </p>
                  <p>
                    We offer online slot booking for 5-a-side Football and Cricket matches during operating hours daily.
                  </p>
                </>
              )}

              {activePolicyModal === 'contact' && (
                <>
                  <div className="bg-neutral-900/40 border border-neutral-800 p-4 space-y-2">
                    <p className="font-bold text-white uppercase text-sm">GOLDEN ARM SPORTS TURF</p>
                    <p><strong className="text-neutral-400">Enterprise Name:</strong> GOLDEN ARM</p>
                    <p><strong className="text-neutral-400">Facility Type:</strong> Physical Sports Turf (Football &amp; Cricket)</p>
                    <p><strong className="text-neutral-400">Address:</strong> Sports City Complex, Alakode, Kannur, Kerala – 670571</p>
                    <p><strong className="text-neutral-400">Operating Hours:</strong> {is24Hours ? '24 Hours / 7 Days a week' : `${formatTime12h(publicSettings.operating_hours_start)} – ${formatTime12h(publicSettings.operating_hours_end)} Daily`}</p>
                    <p><strong className="text-neutral-400">Service:</strong> Sports Turf Slot Reservation</p>
                    <p><strong className="text-neutral-400">Customer Care:</strong> <a href="tel:8078326241" className="text-[#22c55e] font-mono hover:underline">80783 26241</a></p>
                    <p><strong className="text-neutral-400">Email:</strong> <a href="mailto:kevinmanu2777@gmail.com" className="text-[#22c55e] font-mono hover:underline">kevinmanu2777@gmail.com</a></p>
                    <p className="text-[11px] text-neutral-400 pt-2 border-t border-neutral-800">Website Owned by KEVIN MANU</p>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setActivePolicyModal(null);
                        setCurrentTab('contact');
                        window.history.pushState({}, '', '/contact');
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className="px-4 py-2 border border-[#22c55e] text-[#22c55e] hover:bg-[#22c55e]/10 text-xs font-bold uppercase tracking-wider text-center transition cursor-pointer"
                    >
                      Open Dedicated Contact Page &rarr;
                    </button>
                  </div>
                  <p className="text-[11px] text-neutral-400">
                    For slot availability, group bookings, or venue inquiries, please visit our venue, call customer care, or book directly online via our slot reservation system.
                  </p>
                </>
              )}

              {activePolicyModal === 'terms' && (
                <>
                  <p><strong className="text-white">1. Service Definition</strong><br/>
                  GOLDEN ARM provides physical sports turf slot reservation services at Sports City Complex, Alakode, Kannur, Kerala – 670571. Bookings are strictly for physical sports recreation (Football and Cricket).</p>
                  
                  <p><strong className="text-white">2. Slot Reservations &amp; Rules</strong><br/>
                  Players must select an available 60-minute time slot and complete customer details. Players are expected to arrive 10 minutes before their scheduled slot start time. Footwear appropriate for synthetic turf (turf shoes or flat sports shoes; strictly no metal studs) must be worn.</p>
                  
                  <p><strong className="text-white">3. Pricing &amp; Venue Rules</strong><br/>
                  Rates range between ₹{publicSettings.price_per_slot_day || 1200} – ₹{publicSettings.price_per_slot_night || 1500} per 60-minute slot. Advance payments reserve the slot, and remaining balance payments are settled at the venue prior to play. Unsportsmanlike conduct, venue damage, or illegal activities are strictly prohibited.</p>

                  <p><strong className="text-white">4. Age Eligibility (Minors &amp; Children Safeguard)</strong><br/>
                  In accordance with Section 9 of the Digital Personal Data Protection (DPDP) Act, 2023, individuals creating an account or reserving slots online must be at least 18 years of age. Minors under 18 years may only use the turf facility under the direct supervision, reservation, and consent of a parent or legal guardian.</p>
                </>
              )}

              {activePolicyModal === 'privacy' && (
                <>
                  <p><strong className="text-white">1. Data Collection &amp; Purpose Limitation (DPDP Act, 2023)</strong><br/>
                  GOLDEN ARM collects digital personal data—specifically customer Name, Phone Number, and optional Email Address—strictly for necessary and specified purposes: processing slot reservations, user identity verification via OTP, issuing digital booking passes, and communicating payment receipts. In adherence to data minimization standards, we do not collect biometric identifiers, government IDs, or live location tracking.</p>
                  
                  <p><strong className="text-white">2. Payment Security &amp; Financial Data</strong><br/>
                  All advance transactions are processed securely through RBI-authorized payment gateways (Cashfree / Razorpay). GOLDEN ARM does not collect, store, or process customer debit/credit card numbers, CVVs, or UPI PINs on its servers.</p>
                  
                  <p><strong className="text-white">3. Security Safeguards &amp; Storage Limitation</strong><br/>
                  Customer account credentials are secured using industry-standard salted hashing (bcrypt) and encrypted transport (HTTPS/TLS). Personal data is retained strictly for the duration necessary to service court bookings and meet statutory financial reporting obligations under Indian law.</p>
                  
                  <p><strong className="text-white">4. Rights of the Data Principal</strong><br/>
                  Under the Digital Personal Data Protection Act, 2023, customers (Data Principals) possess the right to:
                  <br/>• <strong>Right to Access:</strong> Inquire about personal data processed by the facility.
                  <br/>• <strong>Right to Correction &amp; Erasure:</strong> Request correction of inaccurate information or complete deletion of account records.
                  <br/>• <strong>Right to Withdraw Consent:</strong> Withdraw consent for non-essential communications at any time via App Settings or by notifying the Grievance Officer.
                  <br/>Account deletion requests will be completed within 30 calendar days, retaining only records required by tax and accounting statutes.</p>

                  <p><strong className="text-white">5. Grievance Redressal Mechanism (Section 8(10) DPDP Act)</strong><br/>
                  If you have questions, concerns, or grievances regarding your personal data or wish to exercise your erasure rights, please contact our designated Grievance Redressal Officer:
                  <br/><span className="text-[#22c55e] font-bold">Grievance Redressal Officer:</span> Ratheesh Pacheni
                  <br/><span className="text-neutral-400">Designation:</span> Managing Partner / Data Grievance Officer
                  <br/><span className="text-neutral-400">Enterprise:</span> GOLDEN ARM SPORTS TURF
                  <br/><span className="text-neutral-400">Address:</span> Sports City Complex, Alakode, Kannur, Kerala – 670571
                  <br/><span className="text-neutral-400">Email:</span> <a href="mailto:ratheeshpacheni@gmail.com?subject=DPDP%20Data%20Grievance%20Request" className="text-[#22c55e] underline">ratheeshpacheni@gmail.com</a>
                  <br/>All grievances are formally acknowledged within 48 hours and resolved within 30 calendar days. If a grievance is not redressed satisfactorily, you maintain the statutory right to register a complaint with the Data Protection Board of India.</p>
                </>
              )}

              {activePolicyModal === 'cancellation' && (
                <>
                  <p><strong className="text-white">1. Slot Cancellation</strong><br/>
                  Customers may cancel booked slots online or by contacting administration. Cancellations made prior to the configured window [Default: 4 hours before slot start time] are eligible for slot rescheduling or refund processing.</p>
                  
                  <p><strong className="text-white">2. Refund Processing</strong><br/>
                  Advance payments for validly cancelled slots will be processed back via the original payment mode or credited as booking passes as per enterprise rules [Owner Policy Input: Refund processing takes 5-7 business days].</p>
                  
                  <p><strong className="text-white">3. No-Show &amp; Venue Policy</strong><br/>
                  Failure to arrive for a reserved slot without prior notice may result in forfeiture of the advance deposit. GOLDEN ARM reserves the right to reschedule slots due to extreme weather or force majeure conditions.</p>
                </>
              )}
            </div>

            <div className="mt-6 pt-4 border-t border-neutral-900 flex justify-end">
              <button
                onClick={() => setActivePolicyModal(null)}
                className="px-6 py-2.5 bg-[#22c55e] text-black font-extrabold text-xs uppercase tracking-wider rounded-none hover:bg-[#1db252] transition cursor-pointer"
              >
                Close Policy
              </button>
            </div>
          </div>
        </div>
      )}

      {/* GLOBAL BOOKING CONFIRMATION & RECEIPT VOUCHER MODAL */}
      {confirmedBooking && (
        <div className="fixed inset-0 z-[95] bg-black/90 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="w-full max-w-md bg-[#0a0a0a] border-2 border-[#22c55e] p-6 shadow-[0_0_50px_rgba(34,197,94,0.35)] relative">
            <div className="flex items-center justify-between border-b border-neutral-800 pb-3 mb-4">
              <div className="flex items-center gap-2">
                <CheckCircle className="w-5 h-5 text-[#22c55e]" />
                <span className="text-xs font-black text-white uppercase tracking-wider">
                  Booking Confirmed!
                </span>
              </div>
              <button 
                onClick={() => setConfirmedBooking(null)}
                className="p-1 border border-neutral-800 text-neutral-400 hover:text-white transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs mb-5">
              <div className="p-3 bg-[#22c55e]/10 border border-[#22c55e]/20 text-[10px] text-[#22c55e] font-bold uppercase tracking-wider flex items-center justify-between">
                <span>Slot Booked &amp; Confirmed!</span>
                <span className="font-mono text-neutral-300">REF: {confirmedBooking.id?.substring(0, 8).toUpperCase()}</span>
              </div>
              <div className="bg-neutral-900/60 p-4 border border-neutral-800 space-y-2.5">
                <div className="flex justify-between">
                  <span className="text-[10px] text-neutral-400 font-bold uppercase">Date</span>
                  <span className="font-bold text-white">
                    {formatDateDisplayLong(confirmedBooking.slot?.date || confirmedBooking.date)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[10px] text-neutral-400 font-bold uppercase">Time Duration</span>
                  <span className="font-bold text-[#22c55e]">
                    {formatTime12h(confirmedBooking.slot?.start_time || confirmedBooking.start_time)} - {formatTime12h(confirmedBooking.slot?.end_time || confirmedBooking.end_time)}
                  </span>
                </div>
                <div className="flex justify-between border-t border-neutral-800/80 pt-2">
                  <span className="text-[10px] text-neutral-400 font-bold uppercase">Player</span>
                  <span className="font-bold text-white uppercase truncate max-w-[200px]">
                    {confirmedBooking.customer_name || user?.name || 'Player'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[10px] text-neutral-400 font-bold uppercase">Total Court Price</span>
                  <span className="font-bold text-white">
                    ₹{confirmedBooking.total_amount || confirmedBooking.slot?.price || confirmedBooking.slot_price || 1200}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[10px] text-[#22c55e] font-bold uppercase">Paid Online (Advance)</span>
                  <span className="font-bold text-[#22c55e]">₹{confirmedBooking.advance_paid_amount}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[10px] text-amber-500 font-bold uppercase">Due at Venue</span>
                  <span className="font-bold text-amber-500">₹{confirmedBooking.balance_amount}</span>
                </div>
              </div>
              <div className="p-2.5 bg-[#22c55e]/5 border border-[#22c55e]/15 text-[10px] text-neutral-300 font-semibold">
                Please pay remaining <strong className="text-amber-400">₹{confirmedBooking.balance_amount}</strong> at the venue upon arrival.
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <button
                onClick={() => { setCurrentTab('passes'); }}
                className="py-3 border-2 border-[#22c55e] text-[#22c55e] hover:bg-[#22c55e]/15 font-black text-xs uppercase tracking-wider transition cursor-pointer text-center"
              >
                View Voucher
              </button>
              <button
                onClick={() => setConfirmedBooking(null)}
                className="py-3 bg-[#22c55e] text-black font-black text-xs uppercase tracking-wider hover:bg-[#1db252] transition cursor-pointer shadow-[2px_2px_0px_#000] text-center"
              >
                Book More Slots
              </button>
            </div>
          </div>
        </div>
      )}

      {/* RETURN TO WEBSITE & RECEIPT NOTICE POPUP */}
      {showPaymentNoticeModal && !confirmedBooking && (
        <div className="fixed inset-0 bg-black/90 backdrop-blur-md z-[70] flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-[#0a0a0a] border-2 border-[#22c55e] p-6 text-center relative shadow-[0_0_40px_rgba(34,197,94,0.25)] animate-in fade-in zoom-in-95 duration-200">
            <button
              type="button"
              onClick={() => {
                setShowPaymentNoticeModal(false);
                if (selectedSlot) handleCloseBooking();
              }}
              className="absolute top-4 right-4 text-neutral-400 hover:text-white p-1 cursor-pointer"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="w-14 h-14 rounded-full bg-[#22c55e]/10 border border-[#22c55e]/30 flex items-center justify-center mx-auto mb-4 text-[#22c55e]">
              <AlertTriangle className="w-7 h-7" />
            </div>

            <span className="text-[9px] font-bold text-[#22c55e] uppercase tracking-widest block mb-1">
              Booking Notice
            </span>
            <h3 className="text-base font-black text-white uppercase mb-3">
              Payment &amp; Receipt Instruction
            </h3>

            <div className="bg-neutral-900/70 border border-neutral-800 p-4 mb-5 text-left text-xs space-y-3">
              <div className="flex items-start gap-2.5">
                <div className="w-5 h-5 rounded-full bg-[#22c55e]/20 text-[#22c55e] font-black text-[10px] flex items-center justify-center shrink-0 mt-0.5">
                  1
                </div>
                <p className="text-neutral-200 text-[11px] leading-relaxed">
                  After completing payment in your <strong className="text-white">UPI app (GPay / PhonePe / Paytm)</strong> or bank, <strong className="text-[#22c55e]">please return immediately to this website</strong>.
                </p>
              </div>

              <div className="flex items-start gap-2.5">
                <div className="w-5 h-5 rounded-full bg-[#22c55e]/20 text-[#22c55e] font-black text-[10px] flex items-center justify-center shrink-0 mt-0.5">
                  2
                </div>
                <p className="text-neutral-200 text-[11px] leading-relaxed">
                  <strong className="text-white">Wait for the receipt:</strong> Do not close or refresh this page. Your official booking confirmation receipt will be generated automatically.
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => setShowPaymentNoticeModal(false)}
                className="w-full py-3.5 bg-[#22c55e] hover:bg-[#1db252] text-black font-black uppercase text-xs tracking-wider transition shadow-[2px_2px_0px_#000] cursor-pointer"
              >
                {selectedSlot ? 'I Understand, Proceed to Book' : 'I Understand, Proceed to Select Slots'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowPaymentNoticeModal(false);
                  if (selectedSlot) {
                    handleCloseBooking();
                  } else {
                    setCurrentTab('home');
                  }
                }}
                className="w-full py-2 text-neutral-400 hover:text-white text-xs font-bold uppercase tracking-wider transition cursor-pointer"
              >
                {selectedSlot ? 'Cancel' : 'Back to Home'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* BOOKING MODAL (BOTTOM DRAWER) */}
      {selectedSlot && (holdData ? holdTimeLeft > 0 : true) && (
        <div className="fixed inset-0 bg-black/85 backdrop-blur-xs z-50 flex items-end justify-center p-4">
          <button type="button" aria-label="Close modal" tabIndex={-1} className="absolute inset-0 cursor-default" onClick={handleCloseBooking}></button>

          <div className="w-full max-w-sm bg-neutral-950 border border-neutral-800 rounded-none relative z-10 p-5 transform translate-y-0 transition duration-300 animate-in slide-in-from-bottom duration-300">
            
            <div className="mb-4 pb-3 border-b border-neutral-900">
              <span className="text-[9px] font-bold text-[#22c55e] uppercase tracking-widest">
                Slot Reservation
              </span>
              <h3 className="text-lg font-black text-white mt-1 uppercase">
                {formatTime12h(selectedSlot.start_time)} to {formatTime12h(selectedSlot.end_time)}
              </h3>
              <p className="text-[10px] text-neutral-400 mt-1 uppercase font-semibold">
                Date: {formatDateDisplayShort(selectedSlot.date)}
              </p>
            </div>

            {bookingError && (
              <div className="p-3 mb-4 border border-red-950 bg-red-950/20 text-xs text-red-500 font-bold">
                {bookingError}
              </div>
            )}

            {bookingLoading && !holdData ? (
              <div className="flex flex-col items-center justify-center py-8">
                <Loader2 className="w-6 h-6 text-[#22c55e] animate-spin mb-2" />
                <p className="text-[10px] text-neutral-500 uppercase tracking-widest font-bold">Reserving your slot...</p>
              </div>
            ) : holdData ? (
              <form onSubmit={handleBookingSubmit} className="space-y-4">
                {/* Hold Timer Alert Banner */}
                <div className="p-2.5 border border-amber-950/60 bg-amber-950/10 text-amber-500 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider">
                  <span className="flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-amber-500" /> Slot held for payment
                  </span>
                  <span className="font-mono text-xs">
                    {Math.floor(holdTimeLeft / 60)}:{(holdTimeLeft % 60).toString().padStart(2, '0')}
                  </span>
                </div>

                {/* Player details */}
                <div className="space-y-2 bg-neutral-900/20 border border-neutral-900 p-3">
                  <div className="flex justify-between items-center text-xs">
                    <span className="text-[8px] font-bold text-neutral-600 uppercase tracking-widest">Player</span>
                    <span className="font-black text-white uppercase">{user?.name}</span>
                  </div>
                  <div className="flex justify-between items-center text-xs">
                    <span className="text-[8px] font-bold text-neutral-600 uppercase tracking-widest">Phone</span>
                    <span className="font-bold text-neutral-400">+91 {user?.phone}</span>
                  </div>
                </div>

                {/* Payment Breakdown Box */}
                <div className="bg-neutral-950 border border-[#22c55e]/20 p-3.5 space-y-2.5">
                  <div className="flex justify-between items-center text-xs">
                    <span className="text-[9px] font-bold text-neutral-400 uppercase tracking-wider">Total Slot Price</span>
                    <span className="font-bold text-white">₹{holdData.totalAmount}</span>
                  </div>
                  <div className="flex justify-between items-center text-xs border-b border-neutral-900 pb-2">
                    <span className="text-[9px] font-bold text-[#22c55e] uppercase tracking-wider flex items-center gap-1">
                      Advance Due Now ({holdData.advancePct}%)
                    </span>
                    <span className="font-black text-[#22c55e] text-sm">₹{holdData.advanceAmount}</span>
                  </div>
                  <div className="flex justify-between items-center text-xs pt-1">
                    <span className="text-[9px] font-bold text-neutral-400 uppercase tracking-wider">Balance at Venue</span>
                    <span className="font-bold text-neutral-300">₹{holdData.balanceAmount}</span>
                  </div>
                </div>

                {/* Return to website reminder */}
                <div className="p-3 border border-[#22c55e]/30 bg-[#22c55e]/10 text-[#22c55e] flex items-start gap-2.5 text-[10px] font-bold">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-[#22c55e] mt-0.5" />
                  <span className="leading-snug">
                    Important: After paying via UPI or Card, please return directly to this website and wait for your official confirmation receipt.
                  </span>
                </div>

                <div className="flex gap-3 pt-2">
                  <button
                    type="button"
                    onClick={handleCloseBooking}
                    className="flex-1 py-3 border border-neutral-900 text-neutral-500 hover:text-white font-bold text-xs uppercase tracking-wider rounded-none transition"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={bookingLoading || holdTimeLeft <= 0}
                    className="flex-2 py-3 bg-[#22c55e] hover:bg-[#1db252] disabled:opacity-50 text-black font-extrabold text-xs uppercase tracking-wider rounded-none shadow-[2px_2px_0px_#000] transition flex items-center justify-center gap-1.5"
                  >
                    {bookingLoading ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" /> PAYING...
                      </>
                    ) : (
                      `PAY ADVANCE ₹${holdData.advanceAmount}`
                    )}
                  </button>
                </div>
              </form>
            ) : (
              <div className="pt-2 text-center">
                <button
                  type="button"
                  onClick={handleCloseBooking}
                  className="w-full py-3 bg-neutral-900 hover:bg-neutral-850 text-white font-bold text-xs uppercase tracking-wider rounded-none transition"
                >
                  Close
                </button>
              </div>
            )}
          </div>
        </div>
      )}


    </div>
    </div>
  );
}

// ==========================================
// ADMIN DASHBOARD APPLICATION (STEP 4)
// ==========================================
function AdminApp() {
  const [adminToken, setAdminToken] = useState(localStorage.getItem('admin_token'));
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loginLoading, setLoginLoading] = useState(false);

  // Nav Tab
  const [activeTab, setActiveTab] = useState('today');

  // Today Tab Date
  const getISTTodayDateString = () => {
    return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  };

  const [todayDate, setTodayDate] = useState(getISTTodayDateString());

  // Calendar tab date
  const [calendarDate, setCalendarDate] = useState(getISTTodayDateString());
  const [calendarSlots, setCalendarSlots] = useState([]);
  const [selectedSlotDetails, setSelectedSlotDetails] = useState(null);
  const [slotOfferPrice, setSlotOfferPrice] = useState('');
  const [slotPriceMessage, setSlotPriceMessage] = useState('');

  // Block Slots tab state
  const [blockDate, setBlockDate] = useState(getISTTodayDateString());
  const [blockSlotsList, setBlockSlotsList] = useState([]);
  const [selectedBlockSlotIds, setSelectedBlockSlotIds] = useState([]);

  // Data state
  const [bookings, setBookings] = useState([]);
  const [stats, setStats] = useState(null);
  const [settings, setSettings] = useState(null);
  const [loading, setLoading] = useState(false);
  const [actionLoadingId, setActionLoadingId] = useState(null);
  const [adminConfirmModal, setAdminConfirmModal] = useState(null);
  const [settingsError, setSettingsError] = useState('');
  
  // Settings Form State
  const [turfName, setTurfName] = useState('');
  const [hoursStart, setHoursStart] = useState('');
  const [hoursEnd, setHoursEnd] = useState('');
  const [duration, setDuration] = useState(60);
  const [priceDay, setPriceDay] = useState(1200);
  const [priceNight, setPriceNight] = useState(1500);
  const [advancePct, setAdvancePct] = useState(40);
  const [cancelHours, setCancelHours] = useState(4);
  const [sports, setSports] = useState('');
  const [settingsSuccess, setSettingsSuccess] = useState('');

  // Auto-refresh when tab changes
  useEffect(() => {
    if (!adminToken) return;
    loadTabData();
  }, [activeTab, todayDate, calendarDate, blockDate, adminToken]);

  const loadTabData = async () => {
    setLoading(true);
    try {
      if (activeTab === 'today') {
        await fetchBookingsToday();
      } else if (activeTab === 'calendar') {
        await fetchCalendarSlots();
      } else if (activeTab === 'block') {
        await fetchBlockSlots();
      } else if (activeTab === 'settings') {
        await fetchSettings();
      } else if (activeTab === 'stats') {
        await fetchStats();
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const checkAuthStatus = (res) => {
    if (res.status === 401) {
      handleAdminSignOut();
      return false;
    }
    return true;
  };

  const fetchBookingsToday = async () => {
    const res = await fetch(`/api/admin/bookings?date=${todayDate}`, {
      headers: { 'Authorization': `Bearer ${adminToken}` }
    });
    if (!checkAuthStatus(res)) return;
    if (res.ok) {
      const data = await res.json();
      const validBookings = (Array.isArray(data) ? data : []).filter(
        b => Number(b.advance_paid_amount || 0) > 0 && b.booking_status !== 'pending'
      );
      setBookings(validBookings);
    }
  };

  const fetchCalendarSlots = async () => {
    const slotsRes = await fetch(`/api/slots?date=${calendarDate}`);
    if (slotsRes.ok) {
      const slotsData = await slotsRes.json();
      setCalendarSlots(slotsData);
    }
    const bRes = await fetch(`/api/admin/bookings?date=${calendarDate}`, {
      headers: { 'Authorization': `Bearer ${adminToken}` }
    });
    if (!checkAuthStatus(bRes)) return;
    if (bRes.ok) {
      const bData = await bRes.json();
      const validBookings = (Array.isArray(bData) ? bData : []).filter(
        b => Number(b.advance_paid_amount || 0) > 0 && b.booking_status !== 'pending'
      );
      setBookings(validBookings);
    }
  };

  const fetchBlockSlots = async () => {
    const slotsRes = await fetch(`/api/slots?date=${blockDate}`);
    if (slotsRes.ok) {
      const slotsData = await slotsRes.json();
      setBlockSlotsList(slotsData);
      setSelectedBlockSlotIds([]);
    }
  };

  const updateSlotPrice = async (slotId, priceValue) => {
    const numericPrice = Number(priceValue);
    if (!Number.isFinite(numericPrice) || numericPrice <= 0) {
      setSlotPriceMessage('Enter a valid price');
      return;
    }
    setActionLoadingId(slotId);
    setSlotPriceMessage('');
    try {
      const res = await fetch(`/api/admin/slots/${slotId}/price`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${adminToken}`
        },
        body: JSON.stringify({ price: Math.round(numericPrice) })
      });
      if (!checkAuthStatus(res)) return;
      const data = await res.json();
      if (res.ok) {
        setCalendarSlots(prev => prev.map(s => (s.id === slotId ? { ...s, price: data.price } : s)));
        setSelectedSlotDetails(prev => (prev && prev.id === slotId ? { ...prev, price: data.price } : prev));
        setSlotOfferPrice(String(data.price));
        setSlotPriceMessage(`Offer price ₹${data.price} saved`);
      } else {
        setSlotPriceMessage(data.error || 'Failed to update price');
      }
    } catch (err) {
      console.error(err);
      setSlotPriceMessage('Failed to update price');
    } finally {
      setActionLoadingId(null);
    }
  };

  const fetchSettings = async () => {
    const res = await fetch('/api/admin/settings', {
      headers: { 'Authorization': `Bearer ${adminToken}` }
    });
    if (!checkAuthStatus(res)) return;
    if (res.ok) {
      const data = await res.json();
      setSettings(data);
      setTurfName(data.turf_name);
      setHoursStart(data.operating_hours_start);
      setHoursEnd(data.operating_hours_end);
      setDuration(data.slot_duration_minutes);
      setPriceDay(data.price_per_slot_day ?? data.price_per_slot ?? 1200);
      setPriceNight(data.price_per_slot_night ?? data.price_per_slot ?? 1500);
      setAdvancePct(data.advance_payment_percentage);
      setCancelHours(data.cancellation_window_hours ?? 4);
      setSports(data.sport_types_offered);
      setSettingsSuccess('');
    }
  };

  const fetchStats = async () => {
    const res = await fetch('/api/admin/stats', {
      headers: { 'Authorization': `Bearer ${adminToken}` }
    });
    if (!checkAuthStatus(res)) return;
    if (res.ok) {
      const data = await res.json();
      setStats(data);
    }
  };

  const handleAdminLogin = async (e) => {
    e.preventDefault();
    setLoginError('');
    setLoginLoading(true);
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Login failed');
      }
      localStorage.setItem('admin_token', data.token);
      setAdminToken(data.token);
    } catch (err) {
      setLoginError(err.message);
    } finally {
      setLoginLoading(false);
    }
  };

  const handleAdminSignOut = () => {
    localStorage.removeItem('admin_token');
    setAdminToken(null);
  };

  const markBalancePaid = async (bookingId) => {
    setActionLoadingId(bookingId);
    try {
      const res = await fetch(`/api/admin/bookings/${bookingId}/pay-balance`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${adminToken}` }
      });
      if (res.ok) {
        await loadTabData();
        if (selectedSlotDetails && selectedSlotDetails.booking && selectedSlotDetails.booking.id === bookingId) {
          setSelectedSlotDetails({
            ...selectedSlotDetails,
            booking: {
              ...selectedSlotDetails.booking,
              balance_payment_status: 'paid_at_venue'
            }
          });
        }
      }
    } catch (err) {
      console.error(err);
    } finally {
      setActionLoadingId(null);
    }
  };

  const markCompleted = async (bookingId) => {
    setActionLoadingId(bookingId);
    try {
      const res = await fetch(`/api/admin/bookings/${bookingId}/complete`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${adminToken}` }
      });
      if (res.ok) {
        await loadTabData();
        if (selectedSlotDetails && selectedSlotDetails.booking && selectedSlotDetails.booking.id === bookingId) {
          setSelectedSlotDetails({
            ...selectedSlotDetails,
            booking: {
              ...selectedSlotDetails.booking,
              booking_status: 'completed'
            }
          });
        }
      }
    } catch (err) {
      console.error(err);
    } finally {
      setActionLoadingId(null);
    }
  };

  const markNoShow = async (bookingId) => {
    setActionLoadingId(bookingId);
    try {
      const res = await fetch(`/api/admin/bookings/${bookingId}/no-show`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${adminToken}` }
      });
      if (res.ok) {
        await loadTabData();
        if (selectedSlotDetails && selectedSlotDetails.booking && selectedSlotDetails.booking.id === bookingId) {
          setSelectedSlotDetails({
            ...selectedSlotDetails,
            booking: {
              ...selectedSlotDetails.booking,
              booking_status: 'no_show'
            }
          });
        }
      }
    } catch (err) {
      console.error(err);
    } finally {
      setActionLoadingId(null);
    }
  };

  const cancelAndReleaseBooking = async (bookingId) => {
    setActionLoadingId(bookingId);
    try {
      const res = await fetch(`/api/admin/bookings/${bookingId}/cancel-release`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${adminToken}` }
      });
      if (!checkAuthStatus(res)) return;
      if (res.ok) {
        await loadTabData();
        if (selectedSlotDetails && selectedSlotDetails.booking && selectedSlotDetails.booking.id === bookingId) {
          setSelectedSlotDetails({
            ...selectedSlotDetails,
            status: 'available',
            booking: null
          });
        }
      }
    } catch (err) {
      console.error(err);
    } finally {
      setActionLoadingId(null);
    }
  };

  const requestBalancePaid = (bookingId) => {
    setAdminConfirmModal({
      title: 'Collect Balance Payment',
      message: 'Are you sure you want to mark the balance payment as collected at venue?',
      actionText: 'Collect Balance',
      color: 'amber',
      onConfirm: () => markBalancePaid(bookingId)
    });
  };

  const requestCompleted = (bookingId) => {
    setAdminConfirmModal({
      title: 'Complete Booking',
      message: 'Are you sure you want to mark this court booking as completed?',
      actionText: 'Mark Complete',
      color: 'green',
      onConfirm: () => markCompleted(bookingId)
    });
  };

  const requestNoShow = (bookingId) => {
    setAdminConfirmModal({
      title: 'Player No-Show',
      message: 'Are you sure you want to mark this player as no-show?',
      actionText: 'Mark No-Show',
      color: 'red',
      onConfirm: () => markNoShow(bookingId)
    });
  };

  const requestCancelAndRelease = (bookingId) => {
    setAdminConfirmModal({
      title: 'Cancel & Make Slot Available',
      message: 'This will cancel the booking and immediately make the slot available for other players to book.',
      actionText: 'Cancel & Free Slot',
      color: 'red',
      onConfirm: () => cancelAndReleaseBooking(bookingId)
    });
  };

  const toggleBlockSlot = async (slot, shouldBlock) => {
    setActionLoadingId(slot.id);
    try {
      const url = shouldBlock ? '/api/admin/slots/block' : '/api/admin/slots/unblock';
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${adminToken}`
        },
        body: JSON.stringify({ slot_ids: [slot.id] })
      });
      if (res.ok) {
        await loadTabData();
        setSelectedSlotDetails(null);
      } else {
        const data = await res.json();
        alert(data.error || 'Failed to update slot block status');
      }
    } catch (err) {
      console.error(err);
      alert('Error updating slot status');
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleBulkBlockAction = async (shouldBlock) => {
    if (selectedBlockSlotIds.length === 0) return;
    setLoading(true);
    try {
      const url = shouldBlock ? '/api/admin/slots/block' : '/api/admin/slots/unblock';
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${adminToken}`
        },
        body: JSON.stringify({ slot_ids: selectedBlockSlotIds })
      });
      if (res.ok) {
        await loadTabData();
      } else {
        const data = await res.json();
        alert(data.error || 'Failed to update selected slots');
      }
    } catch (err) {
      console.error(err);
      alert('Error updating selected slots');
    } finally {
      setLoading(false);
    }
  };

  const handleSettingsSave = async (e) => {
    e.preventDefault();
    setSettingsSuccess('');
    setSettingsError('');
    setLoading(true);
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${adminToken}`
        },
        body: JSON.stringify({
          turf_name: turfName,
          operating_hours_start: hoursStart,
          operating_hours_end: hoursEnd,
          slot_duration_minutes: duration,
          price_per_slot_day: priceDay,
          price_per_slot_night: priceNight,
          advance_payment_percentage: advancePct,
          cancellation_window_hours: cancelHours,
          sport_types_offered: sports
        })
      });
      if (res.ok) {
        setSettingsSuccess('Settings updated successfully!');
        await fetchSettings();
        await loadTabData();
        fetch('/api/settings/public').then(r => r.json()).then(data => setPublicSettings(data)).catch(() => {});
        if (selectedDate) fetchSlots(selectedDate, true);
        if (calendarDate) fetchCalendarSlots();
      } else {
        const data = await res.json();
        throw new Error(data.error || 'Failed to save settings');
      }
    } catch (err) {
      setSettingsError(err.message);
    } finally {
      setLoading(false);
    }
  };

  if (!adminToken) {
    return (
      <div className="min-h-screen bg-black text-white flex items-center justify-center p-6">
        <div className="w-full max-w-md border border-neutral-900 bg-neutral-950 p-8 shadow-xl">
          <div className="text-center mb-8">
            <div className="inline-flex w-12 h-12 rounded-full bg-[#22c55e]/10 border border-[#22c55e]/30 items-center justify-center text-xl font-black text-[#22c55e] mb-3">
              <Lock className="w-5 h-5" />
            </div>
            <h2 className="text-lg font-black uppercase tracking-wider text-white">Admin Control Panel</h2>
            <p className="text-[10px] text-neutral-500 uppercase tracking-widest font-semibold mt-1">Golden Arm Turf Manager</p>
          </div>

          {loginError && (
            <div className="mb-6 p-4 border border-red-955 bg-red-955/20 text-xs text-red-500 font-bold uppercase tracking-wide">
              {loginError}
            </div>
          )}

          <form onSubmit={handleAdminLogin} className="space-y-5">
            <div>
              <label className="text-[9px] font-bold text-neutral-500 uppercase tracking-widest block mb-2">Admin Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@domain.com"
                className="w-full bg-[#070707] border border-neutral-900 rounded-none p-3.5 text-xs text-white placeholder-neutral-700 focus:outline-none focus:border-[#22c55e]"
              />
            </div>

            <div>
              <label className="text-[9px] font-bold text-neutral-500 uppercase tracking-widest block mb-2">Password</label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full bg-[#070707] border border-neutral-900 rounded-none p-3.5 text-xs text-white placeholder-neutral-700 focus:outline-none focus:border-[#22c55e]"
              />
            </div>

            <button
              type="submit"
              disabled={loginLoading}
              className="w-full py-4 bg-[#22c55e] text-black font-black uppercase text-xs tracking-wider rounded-none shadow-[2px_2px_0px_#000] hover:bg-[#1db252] transition flex items-center justify-center gap-2 cursor-pointer"
            >
              {loginLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Log In Dashboard'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-black text-white flex flex-col md:flex-row">
      <aside className="w-full md:w-64 border-b md:border-b-0 md:border-r border-neutral-900 bg-neutral-950 flex flex-col justify-between p-6 shrink-0">
        <div className="space-y-8">
          <div className="border-b border-neutral-900 pb-5">
            <span className="text-[9px] font-bold text-[#22c55e] uppercase tracking-widest block mb-1">Live Control</span>
            <h2 className="text-sm font-black text-white uppercase tracking-tight">Turf Admin Board</h2>
          </div>

          <nav className="flex flex-row md:flex-col overflow-x-auto md:overflow-x-visible no-scrollbar gap-1">
            {[
              { id: 'today', label: 'Today\'s Bookings' },
              { id: 'calendar', label: 'Calendar Grid' },
              { id: 'block', label: 'Block Slots' },
              { id: 'settings', label: 'Turf Settings' },
              { id: 'stats', label: 'Stats Analytics' }
            ].map(tab => (
              <button
                key={tab.id}
                onClick={() => { setActiveTab(tab.id); setSelectedSlotDetails(null); }}
                className={`py-3 px-4 text-[10px] font-bold uppercase tracking-wider rounded-none text-left whitespace-nowrap transition cursor-pointer ${
                  activeTab === tab.id
                    ? 'bg-[#22c55e]/10 border-l-2 border-[#22c55e] text-[#22c55e]'
                    : 'text-neutral-500 hover:text-white hover:bg-neutral-900/30'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </nav>
        </div>

        <div className="pt-6 border-t border-neutral-900 mt-6 md:mt-0">
          <button
            onClick={handleAdminSignOut}
            className="w-full py-3 border border-red-955 bg-red-955/5 hover:bg-red-955/15 text-red-500 font-extrabold text-[10px] uppercase tracking-wider rounded-none transition flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <XCircle className="w-4 h-4" /> Sign Out
          </button>
        </div>
      </aside>

      <main className="flex-1 p-6 md:p-8 overflow-y-auto">
        {loading && !actionLoadingId ? (
          <div className="min-h-[50vh] flex items-center justify-center">
            <Loader2 className="w-8 h-8 animate-spin text-[#22c55e]" />
          </div>
        ) : (
          <div className="space-y-6">
            {activeTab === 'today' && (
              <div className="space-y-6">
                <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 border-b border-neutral-900 pb-5">
                  <div>
                    <h2 className="text-xl font-black uppercase text-white tracking-tight">Today's Bookings</h2>
                    <p className="text-[10px] text-neutral-500 uppercase tracking-widest mt-1 font-bold">List and verify all game check-ins</p>
                  </div>
                  <input
                    type="date"
                    value={todayDate}
                    onChange={(e) => setTodayDate(e.target.value)}
                    className="bg-neutral-950 border border-neutral-900 p-2 text-xs font-bold text-white focus:outline-none focus:border-[#22c55e]"
                  />
                </div>

                {(() => {
                  const validBookings = bookings.filter(b => Number(b.advance_paid_amount || 0) > 0 && b.booking_status !== 'pending');
                  if (validBookings.length === 0) {
                    return (
                      <div className="border border-neutral-900 p-10 bg-neutral-950/20 text-center uppercase tracking-wide">
                        <p className="text-xs font-bold text-neutral-400">No Bookings Found</p>
                        <p className="text-[9px] text-neutral-600 mt-1">There are no records for {todayDate}</p>
                      </div>
                    );
                  }
                  const totalAdvanceAmount = validBookings.reduce(
                    (sum, b) => sum + Number(b.advance_paid_amount || 0),
                    0
                  );
                  return (
                    <div className="space-y-0">
                      <div className="border border-neutral-900 bg-neutral-950/20 overflow-x-auto">
                        <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-neutral-900 text-[9px] text-neutral-500 uppercase font-black tracking-widest bg-neutral-950/60">
                            <th className="p-4">Time Block</th>
                            <th className="p-4">Customer Details</th>
                            <th className="p-4">Finance Details</th>
                            <th className="p-4 text-center">Payment Status</th>
                            <th className="p-4 text-center">Booking Status</th>
                            <th className="p-4 text-right">Quick Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-neutral-900/60 font-medium">
                          {validBookings.map(b => (
                          <tr key={b.id} className="hover:bg-neutral-950/40 transition">
                            <td className="p-4 font-black text-white">
                              {formatTime12h(b.start_time)} - {formatTime12h(b.end_time)}
                            </td>
                            <td className="p-4">
                              <span className="text-white font-extrabold uppercase block">{b.customer_name}</span>
                              <span className="text-neutral-500 text-[10px] mt-0.5 block">{b.customer_phone}</span>
                            </td>
                            <td className="p-4">
                              <span className="text-white block font-bold">Total: ₹{b.total_amount}</span>
                              <span className="text-[#22c55e] text-[10px] block">Paid Adv: ₹{b.advance_paid_amount}</span>
                            </td>
                            <td className="p-4 text-center">
                              {b.balance_payment_status === 'paid_at_venue' ? (
                                <span className="inline-block px-2 py-0.5 bg-[#22c55e]/10 text-[#22c55e] border border-[#22c55e]/30 text-[9px] font-black uppercase">Paid at Venue</span>
                              ) : (
                                <span className="inline-block px-2 py-0.5 bg-amber-500/10 text-amber-500 border border-amber-500/30 text-[9px] font-black uppercase">Pending Bal (₹{b.balance_amount})</span>
                              )}
                            </td>
                            <td className="p-4 text-center">
                              <span className={`inline-block px-2.5 py-0.5 text-[9px] font-black uppercase border ${
                                b.booking_status === 'confirmed' ? 'bg-[#22c55e]/10 text-[#22c55e] border-[#22c55e]/30' :
                                b.booking_status === 'completed' ? 'bg-blue-500/10 text-blue-400 border-blue-500/30' :
                                b.booking_status === 'no_show' ? 'bg-red-500/10 text-red-400 border-red-500/30' :
                                'bg-neutral-800 text-neutral-400 border-neutral-700/50'
                              }`}>
                                {b.booking_status}
                              </span>
                            </td>
                            <td className="p-4 text-right space-x-2">
                              {b.balance_payment_status === 'pending' && b.booking_status === 'confirmed' && (
                                <button
                                  disabled={actionLoadingId === b.id}
                                  onClick={() => requestBalancePaid(b.id)}
                                  className="px-2 py-1 bg-amber-500 hover:bg-amber-600 text-black font-extrabold text-[9px] uppercase tracking-wider rounded-none cursor-pointer"
                                >
                                  {actionLoadingId === b.id ? 'Saving...' : 'Collect Bal'}
                                </button>
                              )}
                              {b.booking_status === 'confirmed' && (
                                <>
                                  <button
                                    disabled={actionLoadingId === b.id}
                                    onClick={() => requestCompleted(b.id)}
                                    className="px-2 py-1 bg-[#22c55e] hover:bg-[#1db252] text-black font-extrabold text-[9px] uppercase tracking-wider rounded-none cursor-pointer"
                                  >
                                    Complete
                                  </button>
                                  <button
                                    disabled={actionLoadingId === b.id}
                                    onClick={() => requestNoShow(b.id)}
                                    className="px-2 py-1 bg-red-650 hover:bg-red-800 text-white font-extrabold text-[9px] uppercase tracking-wider rounded-none cursor-pointer"
                                  >
                                    No-Show
                                  </button>
                                  <button
                                    disabled={actionLoadingId === b.id}
                                    onClick={() => requestCancelAndRelease(b.id)}
                                    className="px-2 py-1 bg-neutral-800 hover:bg-red-600 text-white font-extrabold text-[9px] uppercase tracking-wider rounded-none cursor-pointer border border-neutral-700"
                                  >
                                    Cancel & Free
                                  </button>
                                </>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                      <div className="border border-t-0 border-neutral-900 bg-neutral-950/60 px-4 py-3.5 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
                        <span className="text-[10px] font-black uppercase tracking-widest text-neutral-400">
                          Total Advance Collected ({validBookings.length} {validBookings.length === 1 ? 'Booking' : 'Bookings'})
                        </span>
                        <span className="text-base font-black text-[#22c55e] tracking-tight">
                          ₹{totalAdvanceAmount.toLocaleString('en-IN')}
                        </span>
                      </div>
                    </div>
                );
              })()}
            </div>
            )}

            {activeTab === 'calendar' && (
              <div className="space-y-6">
                <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 border-b border-neutral-900 pb-5">
                  <div>
                    <h2 className="text-xl font-black uppercase text-white tracking-tight">Calendar Grid</h2>
                    <p className="text-[10px] text-neutral-500 uppercase tracking-widest mt-1 font-bold">View slot statuses and details</p>
                  </div>
                  <input
                    type="date"
                    value={calendarDate}
                    onChange={(e) => { setCalendarDate(e.target.value); setSelectedSlotDetails(null); }}
                    className="bg-neutral-950 border border-neutral-900 p-2 text-xs font-bold text-white focus:outline-none focus:border-[#22c55e]"
                  />
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                  <div className="lg:col-span-2 space-y-4">
                    <h3 className="text-xs font-black uppercase tracking-wider text-neutral-500">Slots Board ({calendarDate})</h3>
                    {calendarSlots.length === 0 ? (
                      <div className="border border-neutral-900 p-10 bg-neutral-950/20 text-center">
                        <p className="text-xs font-bold text-neutral-500 uppercase tracking-wider">No Slots Seeded</p>
                        <p className="text-[9px] text-neutral-600 mt-1 uppercase">Click Settings to verify operating hours and price.</p>
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                        {calendarSlots.map(slot => {
                          const hasB = bookings.find(b => b.slot_id === slot.id);
                          let borderClass = 'border-neutral-900 text-neutral-500';
                          let bgClass = 'bg-neutral-950/30';
                          if (slot.status === 'available') {
                            borderClass = 'border-[#22c55e]/30 text-[#22c55e] hover:bg-[#22c55e]/5';
                          } else if (slot.status === 'booked') {
                            borderClass = 'border-red-500/30 text-red-500 hover:bg-red-500/5';
                          } else if (slot.status === 'blocked') {
                            borderClass = 'border-neutral-800 text-neutral-700 hover:bg-neutral-900/10';
                            bgClass = 'bg-neutral-900/20';
                          } else if (slot.status === 'held') {
                            borderClass = 'border-amber-500/30 text-amber-500 hover:bg-amber-500/5';
                          }

                          const isActive = selectedSlotDetails && selectedSlotDetails.id === slot.id;

                          return (
                            <button
                              key={slot.id}
                              onClick={() => {
                                setSelectedSlotDetails({ ...slot, booking: hasB });
                                setSlotOfferPrice(String(slot.price || ''));
                                setSlotPriceMessage('');
                              }}
                              className={`p-3 border text-left rounded-none transition flex flex-col justify-between cursor-pointer ${borderClass} ${bgClass} ${
                                isActive ? 'ring-1 ring-white' : ''
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2 w-full">
                                <span className="text-[10px] font-black uppercase tracking-tight block">
                                  {formatTime12h(slot.start_time)}
                                </span>
                                <span className="text-[10px] font-black text-white">
                                  ₹{slot.price}
                                </span>
                              </div>
                              <span className="text-[8px] uppercase tracking-widest font-extrabold mt-2 block">
                                {slot.status}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="space-y-4">
                    <h3 className="text-xs font-black uppercase tracking-wider text-neutral-500">Slot Details</h3>
                    {selectedSlotDetails ? (
                      <div className="border border-neutral-900 bg-neutral-950 p-5 space-y-5 animate-in fade-in duration-200">
                        <div>
                          <span className={`text-[8px] border px-2 py-0.5 font-black uppercase tracking-widest ${
                            selectedSlotDetails.status === 'available' ? 'border-[#22c55e] text-[#22c55e]' :
                            selectedSlotDetails.status === 'booked' ? 'border-red-500 text-red-500' :
                            selectedSlotDetails.status === 'blocked' ? 'border-neutral-700 text-neutral-500' :
                            'border-amber-500 text-amber-500'
                          }`}>
                            {selectedSlotDetails.status}
                          </span>
                          <h3 className="text-base font-black text-white mt-3 uppercase">
                            {formatTime12h(selectedSlotDetails.start_time)} - {formatTime12h(selectedSlotDetails.end_time)}
                          </h3>
                          <p className="text-[10px] text-neutral-500 font-bold uppercase mt-1">Date: {formatDateDisplayShort(selectedSlotDetails.date)}</p>
                          <p className="text-xs text-[#22c55e] font-black uppercase mt-1">Slot Price: ₹{selectedSlotDetails.price}</p>
                        </div>

                        {selectedSlotDetails.status !== 'booked' && (
                          <div className="pt-3 border-t border-neutral-900 space-y-3">
                            <div>
                              <span className="text-[9px] text-neutral-500 uppercase font-black tracking-wider block">Set Offer / Custom Price (₹)</span>
                              <div className="grid grid-cols-3 gap-1.5 mt-2">
                                {[600, 800, 900, 1000, 1200, 1500].map(preset => (
                                  <button
                                    key={preset}
                                    type="button"
                                    disabled={actionLoadingId === selectedSlotDetails.id}
                                    onClick={() => {
                                      setSlotOfferPrice(String(preset));
                                      updateSlotPrice(selectedSlotDetails.id, preset);
                                    }}
                                    className={`py-1.5 text-[10px] font-black border transition cursor-pointer ${
                                      Number(selectedSlotDetails.price) === preset
                                        ? 'border-[#22c55e] bg-[#22c55e]/15 text-[#22c55e]'
                                        : 'border-neutral-800 bg-neutral-900/50 text-neutral-300 hover:border-neutral-600'
                                    }`}
                                  >
                                    ₹{preset}
                                  </button>
                                ))}
                              </div>
                            </div>
                            <div className="flex gap-2">
                              <input
                                type="number"
                                min="1"
                                step="1"
                                value={slotOfferPrice}
                                onChange={(e) => setSlotOfferPrice(e.target.value)}
                                placeholder="Custom ₹"
                                className="w-full bg-black border border-neutral-800 px-3 py-2 text-xs font-bold text-white focus:outline-none focus:border-[#22c55e]"
                              />
                              <button
                                type="button"
                                disabled={actionLoadingId === selectedSlotDetails.id}
                                onClick={() => updateSlotPrice(selectedSlotDetails.id, slotOfferPrice)}
                                className="px-3 py-2 bg-[#22c55e] hover:bg-[#1db252] text-black font-black text-[10px] uppercase tracking-wider whitespace-nowrap cursor-pointer"
                              >
                                {actionLoadingId === selectedSlotDetails.id ? 'Saving...' : 'Apply'}
                              </button>
                            </div>
                            {slotPriceMessage && (
                              <p className="text-[10px] font-bold uppercase tracking-wider text-[#22c55e]">
                                {slotPriceMessage}
                              </p>
                            )}
                          </div>
                        )}

                        {selectedSlotDetails.status === 'booked' && !selectedSlotDetails.booking && (
                          <div className="pt-3 border-t border-neutral-900 text-xs text-neutral-400">
                            <span className="text-[9px] text-neutral-500 uppercase font-black block">Reservation Source</span>
                            <span className="text-neutral-300 font-bold block mt-1">Booked offline or via venue manager.</span>
                          </div>
                        )}

                        {selectedSlotDetails.status === 'booked' && selectedSlotDetails.booking && (
                          <div className="space-y-3 pt-3 border-t border-neutral-900 text-xs">
                            <div>
                              <span className="text-[9px] text-neutral-500 uppercase font-black block">Customer Name</span>
                              <span className="text-white font-extrabold uppercase block">{selectedSlotDetails.booking.customer_name}</span>
                            </div>
                            <div>
                              <span className="text-[9px] text-neutral-500 uppercase font-black block">Phone Number</span>
                              <span className="text-white font-bold block">{selectedSlotDetails.booking.customer_phone}</span>
                            </div>
                            <div>
                              <span className="text-[9px] text-neutral-500 uppercase font-black block">Advance Payment Status</span>
                              <span className="text-[#22c55e] font-bold block">Paid: ₹{selectedSlotDetails.booking.advance_paid_amount}</span>
                            </div>
                            <div>
                              <span className="text-[9px] text-neutral-500 uppercase font-black block">Venue Balance Status</span>
                              {selectedSlotDetails.booking.balance_payment_status === 'paid_at_venue' ? (
                                <span className="text-[#22c55e] font-bold block">Paid: ₹{selectedSlotDetails.booking.balance_amount}</span>
                              ) : (
                                <span className="text-amber-500 font-bold block">Pending: ₹{selectedSlotDetails.booking.balance_amount}</span>
                              )}
                            </div>

                            <div className="pt-4 border-t border-neutral-900/60 flex flex-wrap gap-2">
                              {selectedSlotDetails.booking.balance_payment_status === 'pending' && (
                                <button
                                  disabled={actionLoadingId === selectedSlotDetails.id}
                                  onClick={() => requestBalancePaid(selectedSlotDetails.booking.id)}
                                  className="py-2 px-3 bg-amber-500 hover:bg-amber-600 text-black font-bold text-[9px] uppercase tracking-wider cursor-pointer"
                                >
                                  Collect Balance
                                </button>
                              )}
                              {selectedSlotDetails.booking.booking_status === 'confirmed' && (
                                <>
                                  <button
                                    disabled={actionLoadingId === selectedSlotDetails.id}
                                    onClick={() => requestCompleted(selectedSlotDetails.booking.id)}
                                    className="py-2 px-3 bg-[#22c55e] hover:bg-[#1db252] text-black font-bold text-[9px] uppercase tracking-wider cursor-pointer"
                                  >
                                    Complete
                                  </button>
                                  <button
                                    disabled={actionLoadingId === selectedSlotDetails.id}
                                    onClick={() => requestNoShow(selectedSlotDetails.booking.id)}
                                    className="py-2 px-3 bg-red-650 hover:bg-red-800 text-white font-bold text-[9px] uppercase tracking-wider cursor-pointer"
                                  >
                                    No-Show
                                  </button>
                                  <button
                                    disabled={actionLoadingId === selectedSlotDetails.id}
                                    onClick={() => requestCancelAndRelease(selectedSlotDetails.booking.id)}
                                    className="py-2 px-3 bg-neutral-800 hover:bg-red-600 text-white font-bold text-[9px] uppercase tracking-wider border border-neutral-700 cursor-pointer"
                                  >
                                    Cancel & Free
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        )}

                        {selectedSlotDetails.status === 'booked' && !selectedSlotDetails.booking && (
                          <div className="space-y-3 pt-3 border-t border-neutral-900 text-xs">
                            <div className="p-3 border border-amber-500/30 bg-amber-500/5 space-y-2">
                              <div className="flex items-center gap-1.5 text-amber-500">
                                <AlertTriangle className="w-4 h-4 shrink-0" />
                                <span className="text-[10px] font-black uppercase tracking-wider">Orphaned Booked Slot</span>
                              </div>
                              <p className="text-[10px] text-neutral-400">
                                This slot is marked booked in the database, but has no customer booking attached (e.g. from an abandoned payment or offline status change).
                              </p>
                            </div>
                            <div className="pt-2 flex flex-wrap gap-2">
                              <button
                                disabled={actionLoadingId === selectedSlotDetails.id}
                                onClick={() => toggleBlockSlot(selectedSlotDetails, false)}
                                className="py-2.5 px-3 bg-[#22c55e] hover:bg-[#1db252] text-black font-extrabold text-[9px] uppercase tracking-wider rounded-none shadow-[2px_2px_0px_#000] cursor-pointer"
                              >
                                {actionLoadingId === selectedSlotDetails.id ? 'Processing...' : 'Reset to Available'}
                              </button>
                              <button
                                disabled={actionLoadingId === selectedSlotDetails.id}
                                onClick={() => toggleBlockSlot(selectedSlotDetails, true)}
                                className="py-2.5 px-3 bg-neutral-900 hover:bg-neutral-800 text-white font-bold text-[9px] uppercase tracking-wider rounded-none cursor-pointer"
                              >
                                {actionLoadingId === selectedSlotDetails.id ? 'Processing...' : 'Mark as Blocked'}
                              </button>
                            </div>
                          </div>
                        )}

                        {selectedSlotDetails.status === 'available' && (
                          <div className="pt-3 border-t border-neutral-900">
                            <button
                              disabled={actionLoadingId === selectedSlotDetails.id}
                              onClick={() => toggleBlockSlot(selectedSlotDetails, true)}
                              className="w-full py-3 bg-neutral-900 hover:bg-neutral-800 text-white font-bold text-xs uppercase tracking-wider rounded-none cursor-pointer"
                            >
                              {actionLoadingId === selectedSlotDetails.id ? 'Processing...' : 'Block Slot'}
                            </button>
                          </div>
                        )}

                        {selectedSlotDetails.status === 'blocked' && (
                          <div className="pt-3 border-t border-neutral-900">
                            <button
                              disabled={actionLoadingId === selectedSlotDetails.id}
                              onClick={() => toggleBlockSlot(selectedSlotDetails, false)}
                              className="w-full py-3 bg-[#22c55e] hover:bg-[#1db252] text-black font-extrabold text-xs uppercase tracking-wider rounded-none shadow-[2px_2px_0px_#000] cursor-pointer"
                            >
                              {actionLoadingId === selectedSlotDetails.id ? 'Processing...' : 'Unblock Slot'}
                            </button>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="border border-neutral-900 border-dashed p-6 text-center text-xs text-neutral-500 uppercase tracking-wider">
                        Select a slot on the grid to inspect details
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'block' && (
              <div className="space-y-6">
                <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 border-b border-neutral-900 pb-5">
                  <div>
                    <h2 className="text-xl font-black uppercase text-white tracking-tight">Block Slots</h2>
                    <p className="text-[10px] text-neutral-500 uppercase tracking-widest mt-1 font-bold">Bulk-manage slot maintenance blocks</p>
                  </div>
                  <input
                    type="date"
                    value={blockDate}
                    onChange={(e) => setBlockDate(e.target.value)}
                    className="bg-neutral-950 border border-neutral-900 p-2 text-xs font-bold text-white focus:outline-none focus:border-[#22c55e]"
                  />
                </div>

                <div className="border border-neutral-900 bg-neutral-950 p-5 space-y-4">
                  <div className="flex justify-between items-center pb-3 border-b border-neutral-900">
                    <span className="text-[10px] font-bold text-neutral-500 uppercase tracking-widest">
                      {selectedBlockSlotIds.length} Slots Selected
                    </span>
                    <div className="space-x-3">
                      <button
                        onClick={() => setSelectedBlockSlotIds([])}
                        className="text-xs text-neutral-500 hover:text-white cursor-pointer"
                      >
                        Clear Selection
                      </button>
                      <button
                        disabled={selectedBlockSlotIds.length === 0}
                        onClick={() => handleBulkBlockAction(true)}
                        className="px-4 py-2 border border-red-500 text-red-500 hover:bg-red-500/10 text-[9px] font-bold uppercase tracking-wider disabled:opacity-30 disabled:hover:bg-transparent cursor-pointer"
                      >
                        Block Selected
                      </button>
                      <button
                        disabled={selectedBlockSlotIds.length === 0}
                        onClick={() => handleBulkBlockAction(false)}
                        className="px-4 py-2 bg-[#22c55e] text-black hover:bg-[#1db252] text-[9px] font-extrabold uppercase tracking-wider disabled:opacity-30 disabled:hover:bg-[#22c55e] cursor-pointer"
                      >
                        Unblock Selected
                      </button>
                    </div>
                  </div>

                  {blockSlotsList.length === 0 ? (
                    <div className="p-8 text-center text-neutral-500 text-xs uppercase font-bold">
                      No slots generated for this date.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                      {blockSlotsList.map(slot => {
                        const isBooked = slot.status === 'booked';
                        const isHeld = slot.status === 'held';
                        const isChecked = selectedBlockSlotIds.includes(slot.id);
                        
                        return (
                          <label
                            key={slot.id}
                            className={`p-4 border text-xs font-bold uppercase cursor-pointer flex items-center gap-3 transition select-none ${
                              isBooked || isHeld ? 'border-neutral-900 bg-neutral-950/20 text-neutral-700 cursor-not-allowed' :
                              isChecked ? 'border-white bg-neutral-900 text-white' :
                              slot.status === 'blocked' ? 'border-neutral-800 text-neutral-500 bg-neutral-950/20' :
                              'border-neutral-900 text-neutral-400 hover:border-neutral-750'
                            }`}
                          >
                            <input
                              type="checkbox"
                              disabled={isBooked || isHeld}
                              checked={isChecked}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setSelectedBlockSlotIds([...selectedBlockSlotIds, slot.id]);
                                } else {
                                  setSelectedBlockSlotIds(selectedBlockSlotIds.filter(id => id !== slot.id));
                                }
                              }}
                              className="w-4 h-4 accent-[#22c55e]"
                            />
                            <div className="flex-1">
                              <span className="block font-black">{formatTime12h(slot.start_time)}</span>
                              <span className="text-[8px] text-neutral-500 uppercase tracking-widest mt-1 block">
                                Status: {slot.status} {isBooked ? '(Cannot edit)' : ''}
                              </span>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {activeTab === 'settings' && (
              <div className="space-y-6">
                <div className="border-b border-neutral-900 pb-5">
                  <h2 className="text-xl font-black uppercase text-white tracking-tight">Turf Settings</h2>
                  <p className="text-[10px] text-neutral-500 uppercase tracking-widest mt-1 font-bold">Configure operating limits and rates</p>
                </div>

                {settingsSuccess && (
                  <div className="p-4 border border-[#22c55e]/30 bg-[#22c55e]/5 text-[#22c55e] text-xs font-bold uppercase tracking-wider animate-fade-in">
                    {settingsSuccess}
                  </div>
                )}

                <form onSubmit={handleSettingsSave} className="border border-neutral-900 bg-neutral-950 p-6 space-y-6 max-w-2xl">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div>
                      <label className="text-[9px] font-bold text-neutral-500 uppercase tracking-widest block mb-2">Turf Name</label>
                      <input
                        type="text"
                        required
                        value={turfName}
                        onChange={(e) => setTurfName(e.target.value)}
                        className="w-full bg-[#070707] border border-neutral-900 rounded-none p-3.5 text-xs text-white focus:outline-none focus:border-[#22c55e]"
                      />
                    </div>

                    <div>
                      <label className="text-[9px] font-bold text-neutral-500 uppercase tracking-widest block mb-2">Sports Offered <span className="text-[8px] text-neutral-600 font-normal">(Comma Separated)</span></label>
                      <input
                        type="text"
                        required
                        value={sports}
                        onChange={(e) => setSports(e.target.value)}
                        className="w-full bg-[#070707] border border-neutral-900 rounded-none p-3.5 text-xs text-white focus:outline-none focus:border-[#22c55e]"
                      />
                    </div>

                    <div className="md:col-span-2 border border-neutral-900 bg-neutral-900/30 p-4 flex items-center justify-between">
                      <div>
                        <span className="text-xs font-black uppercase text-white block">24 Hours Operation</span>
                        <span className="text-[10px] text-neutral-400 block mt-0.5">Enable round-the-clock booking for all 24 slots (12:00 AM – 11:59 PM)</span>
                      </div>
                      <input
                        type="checkbox"
                        checked={hoursStart === '00:00' && (hoursEnd === '24:00' || hoursEnd === '00:00' || hoursEnd === '23:59')}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setHoursStart('00:00');
                            setHoursEnd('24:00');
                          } else {
                            setHoursStart('06:00');
                            setHoursEnd('23:00');
                          }
                        }}
                        className="w-5 h-5 accent-[#22c55e] cursor-pointer"
                      />
                    </div>

                    <div>
                      <label className="text-[9px] font-bold text-neutral-500 uppercase tracking-widest block mb-2">Operating Hours Start</label>
                      <input
                        type="time"
                        required
                        value={hoursStart}
                        onChange={(e) => setHoursStart(e.target.value)}
                        className="w-full bg-[#070707] border border-neutral-900 rounded-none p-3.5 text-xs text-white focus:outline-none focus:border-[#22c55e]"
                      />
                    </div>

                    <div>
                      <label className="text-[9px] font-bold text-neutral-500 uppercase tracking-widest block mb-2">Operating Hours End</label>
                      <input
                        type="time"
                        required
                        value={hoursEnd === '24:00' ? '23:59' : hoursEnd}
                        onChange={(e) => setHoursEnd(e.target.value === '23:59' || e.target.value === '00:00' ? '24:00' : e.target.value)}
                        className="w-full bg-[#070707] border border-neutral-900 rounded-none p-3.5 text-xs text-white focus:outline-none focus:border-[#22c55e]"
                      />
                    </div>

                    <div>
                      <label className="text-[9px] font-bold text-neutral-500 uppercase tracking-widest block mb-2">Slot Duration (Minutes)</label>
                      <select
                        value={duration}
                        onChange={(e) => setDuration(parseInt(e.target.value, 10))}
                        className="w-full bg-[#070707] border border-neutral-900 rounded-none p-3.5 text-xs text-white focus:outline-none focus:border-[#22c55e]"
                      >
                        <option value={30}>30 Minutes</option>
                        <option value={60}>60 Minutes (1 Hour)</option>
                        <option value={90}>90 Minutes</option>
                        <option value={120}>120 Minutes (2 Hours)</option>
                      </select>
                    </div>

                    <div>
                      <label className="text-[9px] font-bold text-neutral-500 uppercase tracking-widest block mb-2">Price Per Slot (6 AM - 6 PM) (₹)</label>
                      <input
                        type="number"
                        required
                        min={0}
                        value={priceDay}
                        onChange={(e) => setPriceDay(parseFloat(e.target.value))}
                        className="w-full bg-[#070707] border border-neutral-900 rounded-none p-3.5 text-xs text-white focus:outline-none focus:border-[#22c55e]"
                      />
                    </div>

                    <div>
                      <label className="text-[9px] font-bold text-neutral-500 uppercase tracking-widest block mb-2">Price Per Slot (6 PM - 6 AM) (₹)</label>
                      <input
                        type="number"
                        required
                        min={0}
                        value={priceNight}
                        onChange={(e) => setPriceNight(parseFloat(e.target.value))}
                        className="w-full bg-[#070707] border border-neutral-900 rounded-none p-3.5 text-xs text-white focus:outline-none focus:border-[#22c55e]"
                      />
                    </div>

                    <div>
                      <label className="text-[9px] font-bold text-neutral-500 uppercase tracking-widest block mb-2">Online Advance Percentage (%)</label>
                      <input
                        type="number"
                        required
                        min={0}
                        max={100}
                        value={advancePct}
                        onChange={(e) => setAdvancePct(parseInt(e.target.value, 10))}
                        className="w-full bg-[#070707] border border-neutral-900 rounded-none p-3.5 text-xs text-white focus:outline-none focus:border-[#22c55e]"
                      />
                    </div>

                    <div>
                      <label className="text-[9px] font-bold text-neutral-500 uppercase tracking-widest block mb-2">Cancellation Window (Hours)</label>
                      <input
                        type="number"
                        required
                        min={0}
                        max={72}
                        value={cancelHours}
                        onChange={(e) => setCancelHours(parseInt(e.target.value, 10))}
                        className="w-full bg-[#070707] border border-neutral-900 rounded-none p-3.5 text-xs text-white focus:outline-none focus:border-[#22c55e]"
                      />
                    </div>


                  </div>

                  <div className="pt-4 border-t border-neutral-900 text-right">
                    <button
                      type="submit"
                      disabled={loading}
                      className="px-6 py-3.5 bg-[#22c55e] text-black font-black uppercase text-xs tracking-wider rounded-none shadow-[2px_2px_0px_#000] hover:bg-[#1db252] transition cursor-pointer"
                    >
                      {loading ? 'Saving...' : 'Save Settings Override'}
                    </button>
                  </div>
                </form>
              </div>
            )}

            {activeTab === 'stats' && (
              <div className="space-y-6">
                <div className="border-b border-neutral-900 pb-5">
                  <h2 className="text-xl font-black uppercase text-white tracking-tight">Stats & Analytics</h2>
                  <p className="text-[10px] text-neutral-500 uppercase tracking-widest mt-1 font-bold">Key performance indicators & revenue trend</p>
                </div>

                {stats ? (
                  <>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                      <div className="border border-neutral-900 bg-neutral-950 p-6">
                        <span className="text-[9px] uppercase font-bold text-neutral-500 tracking-wider">Revenue This Month</span>
                        <div className="flex items-baseline gap-3 mt-2">
                          <span className="text-4xl font-black text-[#22c55e]">₹{stats.revenueThisMonth ?? 0}</span>
                          {stats.monthOverMonthChangePct !== undefined && (
                            <span className={`text-xs font-extrabold px-2 py-0.5 border ${stats.monthOverMonthChangePct >= 0 ? 'bg-emerald-950/40 text-emerald-400 border-emerald-800' : 'bg-red-950/40 text-red-400 border-red-800'}`}>
                              {stats.monthOverMonthChangePct >= 0 ? `+${stats.monthOverMonthChangePct}%` : `${stats.monthOverMonthChangePct}%`} vs last mo
                            </span>
                          )}
                        </div>
                        <span className="text-[8px] text-neutral-600 block mt-2 uppercase font-bold">
                          Last Month: ₹{stats.revenueLastMonth ?? 0}
                        </span>
                      </div>

                      <div className="border border-neutral-900 bg-neutral-950 p-6">
                        <span className="text-[9px] uppercase font-bold text-neutral-500 tracking-wider">Revenue This Week</span>
                        <span className="block text-4xl font-black text-white mt-2">₹{stats.revenueThisWeek}</span>
                        <span className="text-[8px] text-neutral-600 block mt-2 uppercase font-bold">(Advance + Cash collected)</span>
                      </div>

                      <div className="border border-neutral-900 bg-neutral-950 p-6">
                        <span className="text-[9px] uppercase font-bold text-neutral-500 tracking-wider">Bookings This Month</span>
                        <span className="block text-4xl font-black text-white mt-2">{stats.bookingsThisMonth}</span>
                        <span className="text-[8px] text-neutral-600 block mt-2 uppercase font-bold">Confirmed / Completed slots</span>
                      </div>
                    </div>

                    {/* Recharts Area Chart - Interactive Desktop vs Mobile Breakdown */}
                    <InteractiveRevenueChart rawChartData={stats.chartData || []} />
                  </>
                ) : (
                  <div className="text-center p-8 text-neutral-500 text-xs">No stats data found.</div>
                )}
              </div>
            )}
          </div>
        )}
      </main>

      {/* IN-WEBSITE CONFIRMATION MODAL */}
      {adminConfirmModal && (
        <div className="fixed inset-0 bg-black/85 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-neutral-950 border border-neutral-800 p-6 rounded-none shadow-2xl relative animate-in fade-in zoom-in-95 duration-200">
            <h3 className="text-base font-black text-white uppercase tracking-wider mb-2 flex items-center gap-2">
              <AlertTriangle className={`w-5 h-5 ${
                adminConfirmModal.color === 'amber' ? 'text-amber-500' :
                adminConfirmModal.color === 'green' ? 'text-[#22c55e]' : 'text-red-500'
              }`} />
              {adminConfirmModal.title}
            </h3>
            <p className="text-xs text-neutral-300 font-medium mb-6 leading-relaxed">
              {adminConfirmModal.message}
            </p>
            <div className="flex gap-3 justify-end">
              <button
                type="button"
                onClick={() => setAdminConfirmModal(null)}
                className="px-4 py-2 border border-neutral-800 text-neutral-400 hover:text-white font-bold text-xs uppercase tracking-wider rounded-none cursor-pointer transition"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const action = adminConfirmModal.onConfirm;
                  setAdminConfirmModal(null);
                  if (action) action();
                }}
                className={`px-4 py-2 font-extrabold text-xs uppercase tracking-wider rounded-none cursor-pointer transition ${
                  adminConfirmModal.color === 'amber' ? 'bg-amber-500 hover:bg-amber-600 text-black' :
                  adminConfirmModal.color === 'green' ? 'bg-[#22c55e] hover:bg-[#1db252] text-black' :
                  'bg-red-600 hover:bg-red-700 text-white'
                }`}
              >
                {adminConfirmModal.actionText}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ==========================================
// RECHARTS INTERACTIVE AREA CHART COMPONENT
// ==========================================
function InteractiveRevenueChart({ rawChartData = [] }) {
  const [timeRange, setTimeRange] = useState("30d");
  const [Recharts, setRecharts] = useState(null);

  useEffect(() => {
    import('recharts').then(mod => {
      setRecharts(mod);
    });
  }, []);

  const filteredData = React.useMemo(() => {
    if (!rawChartData || rawChartData.length === 0) return [];
    
    // Default to last date in dataset or today
    const lastDateStr = rawChartData[rawChartData.length - 1]?.date || new Date().toISOString().split('T')[0];
    const [ly, lm, ld] = lastDateStr.split('-').map(Number);
    const referenceDate = new Date(ly, lm - 1, ld, 12, 0, 0);

    let daysToSubtract = 30;
    if (timeRange === "90d") daysToSubtract = 90;
    if (timeRange === "7d") daysToSubtract = 7;

    const startDate = new Date(referenceDate);
    startDate.setDate(startDate.getDate() - daysToSubtract);

    return rawChartData.filter((item) => {
      const [iy, im, id] = (item.date || '').split('-').map(Number);
      if (!iy || !im || !id) return false;
      const d = new Date(iy, im - 1, id, 12, 0, 0);
      return d >= startDate;
    });
  }, [rawChartData, timeRange]);

  return (
    <div className="border border-neutral-900 bg-neutral-950 p-6 space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 border-b border-neutral-900 pb-5">
        <div>
          <h3 className="text-base font-black uppercase text-white tracking-wider">Money Earned vs Time</h3>
          <p className="text-[10px] text-neutral-500 uppercase tracking-widest mt-0.5 font-bold">
            Interactive daily revenue trend
          </p>
        </div>

        {/* Timeframe Filter Dropdown */}
        <div className="flex items-center gap-2">
          <select
            value={timeRange}
            onChange={(e) => setTimeRange(e.target.value)}
            className="bg-[#070707] border border-neutral-800 text-white text-xs font-bold uppercase tracking-wider px-3 py-2 focus:outline-none focus:border-[#22c55e] cursor-pointer"
          >
            <option value="90d">Last 3 months</option>
            <option value="30d">Last 30 days</option>
            <option value="7d">Last 7 days</option>
          </select>
        </div>
      </div>

      {/* Recharts Area Chart */}
      <div className="pt-2">
        {!Recharts ? (
          <div className="h-[280px] w-full flex items-center justify-center text-xs text-neutral-500 font-bold uppercase tracking-wider">
            Loading chart engine...
          </div>
        ) : filteredData.length > 0 ? (
          <div className="h-[280px] w-full">
            <Recharts.ResponsiveContainer width="100%" height="100%">
              <Recharts.AreaChart data={filteredData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id="fillRevenue" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#22c55e" stopOpacity={0.8} />
                    <stop offset="95%" stopColor="#22c55e" stopOpacity={0.05} />
                  </linearGradient>
                </defs>

                <Recharts.CartesianGrid vertical={false} stroke="#262626" strokeDasharray="3 3" />

                <Recharts.XAxis
                  dataKey="date"
                  tickLine={false}
                  axisLine={false}
                  tickMargin={8}
                  minTickGap={24}
                  tick={{ fill: '#737373', fontSize: 10, fontWeight: 700 }}
                  tickFormatter={(value) => {
                    const [y, m, d] = (value || '').split('-').map(Number);
                    if (!y || !m || !d) return value;
                    const dateObj = new Date(y, m - 1, d, 12, 0, 0);
                    return dateObj.toLocaleDateString("en-US", {
                      month: "short",
                      day: "numeric",
                    });
                  }}
                />

                <Recharts.Tooltip
                  cursor={{ stroke: '#525252', strokeWidth: 1 }}
                  content={({ active, payload, label }) => {
                    if (active && payload && payload.length) {
                      const [y, m, d] = (label || '').split('-').map(Number);
                      const formattedDate = (y && m && d) ? new Date(y, m - 1, d, 12, 0, 0).toLocaleDateString("en-US", {
                        weekday: "short",
                        month: "short",
                        day: "numeric",
                        year: "numeric"
                      }) : label;
                      const revAmt = payload[0]?.value || 0;

                      return (
                        <div className="bg-neutral-900 border border-neutral-800 p-3 shadow-xl text-xs space-y-1.5 min-w-[150px]">
                          <p className="font-extrabold text-white border-b border-neutral-800 pb-1">{formattedDate}</p>
                          <div className="flex justify-between items-center text-[#22c55e] font-extrabold pt-1">
                            <span>Revenue:</span>
                            <span>₹{revAmt}</span>
                          </div>
                        </div>
                      );
                    }
                    return null;
                  }}
                />

                <Recharts.Area
                  dataKey="revenue"
                  type="monotone"
                  fill="url(#fillRevenue)"
                  stroke="#22c55e"
                  strokeWidth={2}
                />
              </Recharts.AreaChart>
            </Recharts.ResponsiveContainer>
          </div>
        ) : (
          <div className="text-center py-12 text-neutral-600 text-xs font-bold uppercase tracking-wider">
            No chart data recorded for the selected timeframe.
          </div>
        )}

        {/* Custom Legend */}
        <div className="flex justify-center items-center gap-6 mt-4 pt-3 border-t border-neutral-900 text-xs font-extrabold uppercase tracking-wider">
          <span className="flex items-center gap-2 text-[#22c55e]">
            <span className="w-3 h-3 bg-[#22c55e] rounded-xs inline-block"></span> Revenue
          </span>
        </div>
      </div>
    </div>
  );
}
