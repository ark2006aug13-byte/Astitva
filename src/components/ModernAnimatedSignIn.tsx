'use client';

import React, { useState, ChangeEvent, FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { AlertCircle, ArrowRight, Briefcase, CheckCircle2, Compass, Eye, EyeOff, FileText, LockKeyhole, MessageCircle, ShieldCheck } from 'lucide-react';
import { ForgotPasswordModal } from '@/components/ForgotPasswordModal';
import { hasSupabasePublicConfig, supabase } from '@/lib/supabase';
import { apiFetch } from '@/lib/api-fetch';
import { sounds } from '@/utils/sound';

interface ModernAnimatedSignInProps {
  onSuccess?: (user: { email: string; name?: string }) => void;
}

export const ModernAnimatedSignIn: React.FC<ModernAnimatedSignInProps> = ({ onSuccess }) => {
  const router = useRouter();
  const [mode, setMode] = useState<'signin' | 'register'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isForgotPasswordOpen, setIsForgotPasswordOpen] = useState(false);


  const startLocalWorkspace = async (customEmail?: string, customName?: string) => {
    sounds.playClick();
    setIsLoading(true);
    setErrorMessage(null);
    setSuccessMessage('Creating your private workspace...');

    try {
      const workspaceEmail = customEmail || email || 'candidate@careerpilot.local';
      const workspaceName = customName || fullName || 'Candidate';

      // The server issues a private, HTTP-only workspace session.
      const res = await fetch('/api/auth/demo-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: workspaceEmail, name: workspaceName }),
      });

      const data = await res.json();
      if (!data.success) {
        throw new Error(data.error || 'Could not open your workspace.');
      }

      // Clear legacy client-editable identity values left by older builds.
      try {
        localStorage.removeItem('cp_user_id');
        localStorage.removeItem('careerpilot_demo_user');
      } catch {
        // Ignore localStorage restrictions
      }

      sounds.playSuccess();
      setSuccessMessage('Your private workspace is ready.');

      setTimeout(() => {
        setIsLoading(false);
        if (onSuccess) {
          onSuccess({ email: workspaceEmail, name: workspaceName });
        }
        router.push(data.redirect || '/dashboard');
      }, 500);
    } catch (err: unknown) {
      setIsLoading(false);
      setErrorMessage(err instanceof Error ? err.message : 'Could not open your workspace.');
    }
  };

  const handleGoogleLogin = async () => {
    sounds.playClick();
    if (!hasSupabasePublicConfig) {
      setErrorMessage('Google sign-in is unavailable until Supabase Auth is configured.');
      return;
    }
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: typeof window !== 'undefined' ? `${window.location.origin}/onboarding` : undefined,
        },
      });
      if (error) {
        throw error;
      }
    } catch (err: unknown) {
      setIsLoading(false);
      setErrorMessage(err instanceof Error ? err.message : 'Google authentication failed');
    }
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!email || !password) {
      setErrorMessage('Please enter both email and password.');
      return;
    }

    if (mode === 'register' && !fullName.trim()) {
      setErrorMessage('Please enter your full name.');
      return;
    }

    if (!hasSupabasePublicConfig) {
      setErrorMessage('Account sign-in is not configured. Use the local workspace option in this environment.');
      return;
    }

    sounds.playClick();
    setIsLoading(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      if (mode === 'register') {
        const { error: signUpError } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: {
              full_name: fullName,
            },
          },
        });

        if (signUpError) {
          throw signUpError;
        }

        setSuccessMessage('Account registered! Taking you to CareerPilot Onboarding...');
      } else {
        let { error: signInError } = await supabase.auth.signInWithPassword({
          email,
          password,
        });

        if (signInError) {
          // If credentials are not found, allow Supabase Auth to create the account.
          if (
            signInError.message.includes('Invalid login credentials') ||
            signInError.message.includes('User not found')
          ) {
            const autoSignUp = await supabase.auth.signUp({
              email,
              password,
              options: {
                data: {
                  full_name: fullName || email.split('@')[0],
                },
              },
            });
            if (!autoSignUp.error) {
              signInError = null;
            }
          }
        }

        if (signInError) {
          if (signInError.message.includes('Email not confirmed') || (signInError as any).code === 'email_not_confirmed') {
            throw new Error('Email is not confirmed in the configured Supabase project. Confirm it there, then sign in again.');
          }
          throw signInError;
        }

        setSuccessMessage('Welcome back! Launching your workspace...');
      }

      sounds.playSuccess();

      // Check whether user should go to /onboarding or /dashboard
      let targetRoute = '/onboarding';
      try {
        const checkRes = await apiFetch('/api/profile');
        const checkData = await checkRes.json();
        if (checkData.success && checkData.profile?.onboarding_complete) {
          targetRoute = '/dashboard';
        }
      } catch {
        // Default to onboarding
      }

      setTimeout(() => {
        setIsLoading(false);
        if (onSuccess) {
          onSuccess({ email, name: fullName || email.split('@')[0] });
        }
        router.push(targetRoute);
      }, 700);
    } catch (err: unknown) {
      setIsLoading(false);
      setErrorMessage(err instanceof Error ? err.message : 'Authentication failed.');
    }
  };

  return (
    <section className='grid min-h-[calc(100vh-52px)] w-full bg-[var(--bg)] text-[var(--text-2)] lg:grid-cols-[1.03fr_0.97fr]'>
      <ForgotPasswordModal
        isOpen={isForgotPasswordOpen}
        onClose={() => setIsForgotPasswordOpen(false)}
        defaultEmail={email}
      />

      {/* A warm, editorial welcome panel instead of tech-themed animation. */}
      <aside className='relative hidden min-h-[calc(100vh-52px)] overflow-hidden bg-[#F8EFEC] px-10 py-10 lg:flex lg:flex-col lg:justify-between xl:px-16 xl:py-12'>
        <div aria-hidden='true' className='pointer-events-none absolute -right-28 top-20 h-[25rem] w-[25rem] rounded-full border-[1px] border-white/70' />
        <div aria-hidden='true' className='pointer-events-none absolute -right-16 top-32 h-[21rem] w-[21rem] rounded-full border-[1px] border-rose-200/70' />
        <div aria-hidden='true' className='pointer-events-none absolute bottom-16 left-10 h-40 w-40 rounded-full bg-white/40 blur-3xl' />

        <div className='relative z-10 flex items-center gap-3'>
          <span className='flex h-11 w-11 items-center justify-center rounded-2xl bg-cyan-600 text-white shadow-sm'>
            <Briefcase className='h-5 w-5' strokeWidth={1.8} />
          </span>
          <span>
            <span className='block text-lg font-bold tracking-tight text-[var(--text-1)]'>CareerPilot</span>
            <span className='mt-0.5 block text-[10px] font-semibold uppercase tracking-[0.18em] text-[var(--text-3)]'>A career workspace</span>
          </span>
        </div>

        <div className='relative z-10 my-12 max-w-2xl'>
          <p className='inline-flex items-center gap-2 rounded-full border border-rose-200 bg-white/70 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-cyan-800'>
            <span className='h-2 w-2 rounded-full bg-cyan-600' />
            Make the search feel more manageable
          </p>
          <h1 className='mt-7 max-w-xl font-serif text-5xl font-medium leading-[1.08] tracking-tight text-[var(--text-1)] xl:text-6xl'>
            Your next move, at a pace that feels <span className='italic text-cyan-700'>right for you.</span>
          </h1>
          <p className='mt-6 max-w-lg text-base leading-7 text-[var(--text-2)]'>
            Keep the important pieces together: roles you are exploring, materials you want to review, and conversations you are preparing for.
          </p>

          <div className='mt-10 max-w-xl overflow-hidden rounded-[26px] border border-white/90 bg-white/85 shadow-[0_20px_55px_-38px_rgba(94,52,47,0.38)] backdrop-blur-sm'>
            <div className='flex items-center justify-between gap-4 border-b border-[var(--border)] px-5 py-4 sm:px-6'>
              <div>
                <p className='text-sm font-semibold text-[var(--text-1)]'>A thoughtful place to begin</p>
                <p className='mt-1 text-xs text-[var(--text-3)]'>Your search, organized around you</p>
              </div>
              <span className='rounded-full bg-[#FDF0EC] px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-cyan-800'>One step at a time</span>
            </div>
            <div className='divide-y divide-[var(--border)] px-5 sm:px-6'>
              <div className='flex items-center gap-4 py-4'>
                <span className='flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FDF0EC] text-cyan-700'><Compass className='h-4 w-4' /></span>
                <div className='min-w-0 flex-1'>
                  <p className='text-sm font-semibold text-[var(--text-1)]'>Explore roles that fit</p>
                  <p className='mt-0.5 text-xs leading-5 text-[var(--text-3)]'>See why a role may suit your experience.</p>
                </div>
                <span className='text-xs font-medium text-[var(--text-3)]'>01</span>
              </div>
              <div className='flex items-center gap-4 py-4'>
                <span className='flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FDF0EC] text-cyan-700'><FileText className='h-4 w-4' /></span>
                <div className='min-w-0 flex-1'>
                  <p className='text-sm font-semibold text-[var(--text-1)]'>Shape your materials</p>
                  <p className='mt-0.5 text-xs leading-5 text-[var(--text-3)]'>Review every draft before you use it.</p>
                </div>
                <span className='text-xs font-medium text-[var(--text-3)]'>02</span>
              </div>
              <div className='flex items-center gap-4 py-4'>
                <span className='flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FDF0EC] text-cyan-700'><MessageCircle className='h-4 w-4' /></span>
                <div className='min-w-0 flex-1'>
                  <p className='text-sm font-semibold text-[var(--text-1)]'>Prepare for what is next</p>
                  <p className='mt-0.5 text-xs leading-5 text-[var(--text-3)]'>Keep interview notes and plans in reach.</p>
                </div>
                <span className='text-xs font-medium text-[var(--text-3)]'>03</span>
              </div>
            </div>
          </div>
        </div>

        <div className='relative z-10 flex max-w-lg items-start gap-3 border-t border-rose-200/80 pt-5 text-xs leading-5 text-[var(--text-2)]'>
          <ShieldCheck className='mt-0.5 h-4 w-4 shrink-0 text-cyan-700' />
          <p><span className='font-semibold text-[var(--text-1)]'>You stay in control.</span> Your materials remain drafts until you decide what to do with them.</p>
        </div>
      </aside>

      {/* Sign-in area: clear labels, calm spacing, and no distracting motion. */}
      <div className='relative flex min-h-[calc(100vh-52px)] items-center justify-center overflow-hidden px-5 py-8 sm:px-10 lg:px-12'>
        <div aria-hidden='true' className='pointer-events-none absolute -right-20 top-8 h-56 w-56 rounded-full bg-rose-100/60 blur-3xl lg:hidden' />
        <div className='relative z-10 w-full max-w-md'>
          <div className='mb-7 flex items-center gap-3 lg:hidden'>
            <span className='flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-600 text-white'>
              <Briefcase className='h-5 w-5' strokeWidth={1.8} />
            </span>
            <span>
              <span className='block text-base font-bold text-[var(--text-1)]'>CareerPilot</span>
              <span className='text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--text-3)]'>A career workspace</span>
            </span>
          </div>

          <div className='mb-6'>
            <p className='text-[11px] font-bold uppercase tracking-[0.17em] text-cyan-700'>Your workspace</p>
            <h2 className='mt-2 font-serif text-4xl font-medium tracking-tight text-[var(--text-1)]'>
              {hasSupabasePublicConfig ? (mode === 'signin' ? 'Welcome back.' : 'Let’s get started.') : 'A calmer place to plan.'}
            </h2>
            <p className='mt-3 text-sm leading-6 text-[var(--text-2)]'>
              {hasSupabasePublicConfig
                ? mode === 'signin'
                  ? 'Sign in to pick up where you left off.'
                  : 'Create an account for your career workspace.'
                : 'Gather your next steps, review your drafts, and move forward when you are ready.'}
            </p>
          </div>

          <div className='rounded-[26px] border border-[var(--border)] bg-[var(--surface)] p-6 shadow-[0_20px_55px_-34px_rgba(94,52,47,0.3)] sm:p-8'>
            {errorMessage && (
              <div role='alert' className='mb-4 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm leading-5 text-rose-800'>
                <AlertCircle className='mt-0.5 h-4 w-4 shrink-0 text-rose-600' />
                <span>{errorMessage}</span>
              </div>
            )}

            {successMessage && (
              <div role='status' className='mb-4 flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-sm leading-5 text-emerald-800'>
                <CheckCircle2 className='mt-0.5 h-4 w-4 shrink-0 text-emerald-700' />
                <span>{successMessage}</span>
              </div>
            )}

            {hasSupabasePublicConfig ? (
              <div className='space-y-5'>
                <button
                  type='button'
                  onClick={handleGoogleLogin}
                  disabled={isLoading}
                  className='flex h-12 w-full items-center justify-center gap-3 rounded-xl border border-[var(--border)] bg-white text-sm font-semibold text-[var(--text-1)] transition hover:border-rose-300 hover:bg-[#FFFAF9] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-cyan-600/15 disabled:cursor-not-allowed disabled:opacity-60'
                >
                  <span className='flex h-7 w-7 items-center justify-center rounded-full border border-[var(--border)] bg-white text-sm font-bold text-rose-600'>G</span>
                  Continue with Google
                </button>

                <div className='flex items-center gap-3 text-[11px] font-medium text-[var(--text-3)]'>
                  <span className='h-px flex-1 bg-[var(--border)]' />
                  <span>or use your email</span>
                  <span className='h-px flex-1 bg-[var(--border)]' />
                </div>

                <form onSubmit={handleSubmit} className='space-y-4'>
                  {mode === 'register' && (
                    <div>
                      <label htmlFor='fullName' className='text-sm font-semibold text-[var(--text-1)]'>Full name</label>
                      <input
                        id='fullName'
                        name='name'
                        type='text'
                        required
                        autoComplete='name'
                        placeholder='How should we address you?'
                        value={fullName}
                        onChange={(event: ChangeEvent<HTMLInputElement>) => setFullName(event.target.value)}
                        className='mt-2 h-12 w-full rounded-xl border border-[var(--border)] bg-[#FFFEFD] px-4 text-sm text-[var(--text-1)] placeholder:text-[var(--text-3)] transition focus:border-cyan-600 focus:outline-none focus:ring-4 focus:ring-cyan-600/10'
                      />
                    </div>
                  )}

                  <div>
                    <label htmlFor='email' className='text-sm font-semibold text-[var(--text-1)]'>Email address</label>
                    <input
                      id='email'
                      name='email'
                      type='email'
                      required
                      autoComplete='email'
                      placeholder='you@example.com'
                      value={email}
                      onChange={(event: ChangeEvent<HTMLInputElement>) => setEmail(event.target.value)}
                      className='mt-2 h-12 w-full rounded-xl border border-[var(--border)] bg-[#FFFEFD] px-4 text-sm text-[var(--text-1)] placeholder:text-[var(--text-3)] transition focus:border-cyan-600 focus:outline-none focus:ring-4 focus:ring-cyan-600/10'
                    />
                  </div>

                  <div>
                    <div className='flex items-center justify-between gap-3'>
                      <label htmlFor='password' className='text-sm font-semibold text-[var(--text-1)]'>Password</label>
                      {mode === 'signin' && (
                        <button
                          type='button'
                          onClick={() => setIsForgotPasswordOpen(true)}
                          className='text-xs font-semibold text-cyan-700 underline decoration-transparent underline-offset-4 transition hover:decoration-current focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-600/30'
                        >
                          Forgot password?
                        </button>
                      )}
                    </div>
                    <div className='relative mt-2'>
                      <input
                        id='password'
                        name='password'
                        type={showPassword ? 'text' : 'password'}
                        required
                        autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                        placeholder='Enter your password'
                        value={password}
                        onChange={(event: ChangeEvent<HTMLInputElement>) => setPassword(event.target.value)}
                        className='h-12 w-full rounded-xl border border-[var(--border)] bg-[#FFFEFD] px-4 pr-12 text-sm text-[var(--text-1)] placeholder:text-[var(--text-3)] transition focus:border-cyan-600 focus:outline-none focus:ring-4 focus:ring-cyan-600/10'
                      />
                      <button
                        type='button'
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        onClick={() => setShowPassword(!showPassword)}
                        className='absolute inset-y-0 right-0 flex items-center px-4 text-[var(--text-3)] transition hover:text-[var(--text-1)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-cyan-600/30'
                      >
                        {showPassword ? <Eye className='h-4 w-4' /> : <EyeOff className='h-4 w-4' />}
                      </button>
                    </div>
                  </div>

                  <button
                    type='submit'
                    disabled={isLoading}
                    className='group flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-cyan-600 px-5 text-sm font-semibold text-white shadow-sm transition hover:bg-cyan-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-cyan-600/20 disabled:cursor-not-allowed disabled:opacity-60'
                  >
                    {isLoading ? 'Signing you in…' : mode === 'signin' ? 'Sign in to your workspace' : 'Create your account'}
                    {!isLoading && <ArrowRight className='h-4 w-4 transition-transform group-hover:translate-x-0.5' />}
                  </button>

                  <p className='pt-1 text-center text-sm text-[var(--text-2)]'>
                    {mode === 'signin' ? 'New to CareerPilot?' : 'Already have an account?'}{' '}
                    <button
                      type='button'
                      className='font-semibold text-cyan-700 underline decoration-transparent underline-offset-4 transition hover:decoration-current focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-600/30'
                      onClick={() => {
                        sounds.playClick();
                        setMode(mode === 'signin' ? 'register' : 'signin');
                        setErrorMessage(null);
                        setSuccessMessage(null);
                      }}
                    >
                      {mode === 'signin' ? 'Create an account' : 'Sign in'}
                    </button>
                  </p>
                </form>
              </div>
            ) : process.env.NODE_ENV !== 'production' ? (
              <div className='space-y-4'>
                <div className='flex items-start gap-3 rounded-2xl border border-rose-200 bg-[#FDF0EC] p-4'>
                  <span className='flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-cyan-700 shadow-sm'><LockKeyhole className='h-4 w-4' /></span>
                  <div>
                    <p className='text-sm font-semibold text-[var(--text-1)]'>Private local workspace</p>
                    <p className='mt-1 text-xs leading-5 text-[var(--text-2)]'>Account sign-in is not configured here. This temporary local preview stores records in server memory and resets when the server restarts.</p>
                  </div>
                </div>
                <button
                  type='button'
                  onClick={() => startLocalWorkspace()}
                  disabled={isLoading}
                  className='group flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-cyan-600 px-5 text-sm font-semibold text-white shadow-sm transition hover:bg-cyan-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-cyan-600/20 disabled:cursor-not-allowed disabled:opacity-60'
                >
                  {isLoading ? 'Opening your temporary workspace…' : 'Continue to temporary workspace'}
                  {!isLoading && <ArrowRight className='h-4 w-4 transition-transform group-hover:translate-x-0.5' />}
                </button>
                <p className='text-center text-xs leading-5 text-[var(--text-3)]'>No applications are sent. Everything stays a draft until you choose otherwise.</p>
              </div>
            ) : (
              <div className='rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm leading-6 text-rose-800'>
                Sign-in is not configured for this workspace yet. Please contact your administrator.
              </div>
            )}
          </div>

          <p className='mx-auto mt-5 max-w-sm text-center text-xs leading-5 text-[var(--text-3)]'>
            Your plans and drafts stay yours. Nothing is submitted to an employer from this screen.
          </p>
        </div>
      </div>
    </section>
  );
};
