import React, { useState, useEffect } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Eye, EyeOff, Lock, Mail, ArrowRight, IndianRupee, ShieldCheck, RefreshCw } from 'lucide-react';

export const LoginPage = () => {
  const { login, verifyLoginOtp, resendLoginOtp } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();


  // “Sir, yahan maine LoginPage naam ka ek functional component banaya hai aur
  //  export kiya hai taaki ise doosri files mein use kar sakein. Uske baad useAuth Hook ka use kiya hai,
  //  jisse hum login, OTP verification aur OTP 
  // resend ke functions access kar rahe hain. Phir useNavigate ka use kiya hai 
  // taaki login successful hone ke baad user ko Dashboard par redirect kar sakein. 
  // Aur useLocation ka use current page ki URL aur navigation se related information access karne ke liye kiya hai.”

  // useAuth authentication manage karta hai, 
  // jabki useNavigate ek page se doosre page par redirect karne ke liye use hota hai.

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  // “Sir, yahan maine useState Hook ka use email, password aur 
  // password visibility ko manage karne ke liye kiya hai. 
  // Initially email aur password ko empty rakha hai.
  //  Jab user email aur password enter karta hai, toh setEmail aur setPassword unki values update karte hain.
  //  showPassword ko initially false rakha hai taaki password hidden rahe. Jab user eye icon par click karta hai, 
  // toh setShowPassword ki help se password ko show ya hide kar sakte hai


  const [step, setStep] = useState('credentials');
  const [otp, setOtp] = useState('');
  const [otpEmail, setOtpEmail] = useState('');


  // “Sir, yahan maine teen states banayi hain. Pehli state decide karti hai ki login screen dikhani hai ya OTP screen.
  //  Doosri state user ka entered OTP store karti hai aur teesri state woh email store karti hai jis par OTP bheja gaya hai.”

  // step-->current scrrenn ko store krti h
  // setStep-->scrreen change krti h






  const [infoMessage, setInfoMessage] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resending, setResending] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Yahan infoMessage mein hum information message store karte hain, jaise "OTP sent successfully".
  //  Initially message empty hai aur setInfoMessage se message update karte hain.

  // Yahan hum OTP resend karne ka timer manage kar rahe hain. Initially timer 0 hai. Jab OTP send hota hai, 
  // toh setResendCooldown se timer 30 seconds ka set karte hain.

  // Initially false hai kyunki OTP dobara send nahi ho raha. Jab user Resend OTP par
  //  click karta hai aur OTP bhejne ka process start hota hai, toh ise true karte hain. 
  // Process complete hone par wapas false kar dete hain.

  // Initially false hai kyunki login process start nahi hua hai. Jab user Login button par click karta hai,
  //  toh ise true karte hain aur process complete hone par false kar dete hain.

  // Initially error empty hai aur setError se error message set karte hain. 
  // Agar email ya password galat hai ya koi aur error aata hai, toh use yahan store karte hain.


  const queryParams = new URLSearchParams(location.search);
  const isExpired = queryParams.get('expired') === 'true';

  // Yahan hum current page ki URL se extra information nikal rahe hain.
  // Yahan hum check kar rahe hain ki user ka session expire hua hai ya nahi.
  //  Agar URL mein expired=true hai, toh isExpired true hoga.
  // Otherwise isExpired false hoga.

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setTimeout(() => setResendCooldown((c) => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendCooldown]);

  // Yahan useEffect ka use OTP resend ka countdown automatically chalane ke liye kiya hai.

  // Yahan check kar rahe hain ki timer 0 ya usse kam hai. Agar hai, toh countdown stop ho jaayega.

  // Yahan setTimeout ki help se 1 second ke baad timer ki value 1 se decrease kar rahe hain.
  //  c → Timer ki previous value.
  // c - 1 → Timer ki value 1 se kam karna.
  // 1000 → 1000 milliseconds, yaani 1 second.
  // Jaise: 30 → 29 → 28 → 27 ... → 0.

  // Yahan purane timer ko clear kar rahe hain, taaki unnecessary timers na chalein.

  // Jab bhi resendCooldown ki value change hogi, useEffect dobara chalega.

  const navigateByRole = (user) => {
    if (user.role === 'ROLE_ADMIN') {
      navigate('/admin');
    } else {
      navigate('/dashboard');
    }
  };


  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!email || !password) {
      setError('Please provide both email and password.');
      return;
    }

    setLoading(true);
    setError('');
    setInfoMessage('');

    // e-->event
    // Yahan handleSubmit naam ka function banaya hai, jo user ke Login button par click karke form submit karne par chalta hai. 
    // async ka use asynchronous operations, jaise backend API call, ko handle karne ke liye kiya hai.

    // Jab form submit hota hai toh normally browser page reload karta hai. hum page reload hone se rok rahe hain.

    // Yahan check kar rahe hain ki user ne email ya password empty toh nahi chhoda.
    // Agar email ya password empty hai, toh user ko error message dikhate hain.

    // Agar email aur password dono entered hain, toh loading ko true karte hain, 
    // kyunki ab login process aage badhega.

    // Agar pehle se koi error message hai, toh use clear kar dete hain.

    // Agar pehle se koi information message hai, toh use bhi clear kar dete hain.




    try {
      const result = await login(email, password);
      if (result?.requiresOtp) {
        setOtpEmail(result.email || email.trim().toLowerCase());
        setOtp('');
        setStep('otp');
        setResendCooldown(30);
        setInfoMessage(`A 6-digit login OTP has been sent to ${result.email || email}.`);
      } else {
        navigateByRole(result);
      }
      // Yahan try block use kiya hai, taaki login process mein koi error aaye toh use handle kar sakein.

      // User ka email aur password login function ko pass kar rahe hain. await response aane tak wait karta hai
      //  aur response result mein store hota hai

      // Yahan check kar rahe hain ki user ko login karne ke liye OTP verification ki zarurat hai ya nahi.
      //?. ka use isliye kiya hai taaki agar result available nahi hai toh error na aaye.

      // Yahan OTP wali email store kar rahe hain. Agar response mein email nahi milti,
      //  toh user ki entered email use karte hain.

      // Purane OTP ko clear kar rahe hain, taaki user naya OTP enter kar sake.

      // OTP enter karne ke liye OTP page par shift kar rahe hain.

      // Cooldown ko 30 seconds set kar rahe hain.

      // User ko message dikha rahe hain ki uski email par 6-digit OTP bhej diya gaya hai.

      // Agar OTP verification ki zarurat nahi hai aur login successful hai, 
      // toh user ko uske role ke according Admin Page ya Dashboard par bhej dete hain.



    } catch (err) {
      if (err.code === 'ECONNABORTED' || err.message?.includes('timeout')) {
        setError('Server is warming up from inactivity. Please wait 10 seconds and try again.');
      } else {
        const msg = err.response?.data?.message || err.message || 'Invalid credentials. Please try again.';
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  };

  // yaha hum check kr rhe hai ki login krte time request beech me ruk to ni gai
  // Yahan check kar rahe hain ki server response dene mein zyada time toh nahi laga raha.
  // - ECONNABORTED → Request abort hone ka error code, jo timeout par bhi mil sakta hai.
  // - includes('timeout') → Check karta hai ki error message mein timeout word hai ya nahi.

  // Agar timeout wala error aata hai, toh user ko
  //  10 seconds wait karke dobara login karne ka message dikhate hain.

  // Yahan error message select kar rahe hain.
  // Pehle backend se aaya error message check karenge.
  // Agar woh nahi mila, toh err.message use karenge.
  // Agar dono nahi mile, toh default message "Invalid credentials" use karenge.

  // Jo error message mila hai, usko user ko screen par dikhane ke liye state mein store karte hain.

  // finally block hamesha chalta hai, chahe login successful ho ya error aaye.

  // Login process complete hone par loading ko band kar dete hain.

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    if (otp.trim().length !== 6) {
      setError('Please enter the 6-digit OTP sent to your email.');
      return;
    }


    setLoading(true);
    setError('');

    // Yeh function tab chalta hai jab user OTP enter karke Verify button par click karta hai.
    // Loading ko true kar rahe hain, kyunki ab OTP verification process start hone wala hai.


    try {
      const user = await verifyLoginOtp(otpEmail || email, otp.trim());
      navigateByRole(user);
    } catch (err) {
      const msg = err.response?.data?.message || err.message || 'Invalid or expired OTP. Please try again.';
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  // Email aur OTP ko verification function mein pass kar rahe hain.
  // OTP successfully verify hone ke baad user ko uske role ke according Admin Page ya Dashboard par bhejte hain.


  // OTP verification successful ho ya fail, dono cases mein loading band kar dete hain.

  const handleResendOtp = async () => {
    if (resendCooldown > 0 || resending) return;
    setResending(true);
    setError('');
    setInfoMessage('');

    try {
      await resendLoginOtp(otpEmail || email);
      setResendCooldown(30);
      setInfoMessage(`A new 6-digit login OTP has been sent to ${otpEmail || email}.`);
    } catch (err) {
      const msg = err.response?.data?.message || err.message || 'Failed to resend OTP.';
      setError(msg);
    } finally {
      setResending(false);
    }
  };


  // Yeh function tab chalta hai jab user Resend OTP button par click karta hai.

  // Agar 30 seconds ka timer abhi chal raha hai ya OTP already resend ho raha hai, 
  // toh function ko stop kar dete hain.

  // OTP resend karne ka process start karte hain.

  // User ki email backend ko bhejte hain, taaki naya OTP send ho sake, aur response ka wait karte hain.

  // OTP resend successful ho ya fail, dono cases mein resending state ko false kar dete hain.

  const handleBackToCredentials = () => {
    setStep('credentials');
    setOtp('');
    setError('');
    setInfoMessage('');
  };

  // Yeh function OTP screen se wapas login screen par jaane ke liye banaya hai.

  // Email aur password wali screen dobara dikhate hain.

  return (
    <div className="min-h-screen bg-[#080808] text-white flex flex-col justify-between p-6 bg-radial-gradient">
      {/* Top Brand Link */}
      <div className="max-w-7xl mx-auto w-full flex items-center justify-between">
        <Link to="/" className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#171717] border border-[#292929] flex items-center justify-center text-white">
            <IndianRupee className="w-5 h-5 text-white" />
          </div>
          <span className="text-lg font-bold tracking-wider text-white">AURA FINANCE</span>
        </Link>
        <Link to="/" className="text-xs text-[#A3A3A3] hover:text-white transition-colors">
          ← Return to Home
        </Link>
      </div>

      {/* Main Login Card */}
      <div className="max-w-md w-full mx-auto my-12">
        <div className="fintech-card p-8 shadow-2xl relative">
          <div className="text-center mb-8">
            <h1 className="text-2xl font-extrabold text-white tracking-tight">
              {step === 'otp' ? 'Verify Login OTP' : 'Sign In'}
            </h1>
            <p className="text-xs text-[#737373] mt-1.5">
              {step === 'otp'
                ? 'Enter the 6-digit security code dispatched to your email'
                : 'Access your personal ledger and financial analytics'}
            </p>
          </div>

          {/* Session Expired Banner */}
          {isExpired && step === 'credentials' && (
            <div className="mb-6 p-3 rounded-xl bg-white/5 border border-white/10 text-xs text-[#A3A3A3] text-center">
              Your authentication session has expired. Please sign in again.
            </div>
          )}

          {/* Info Message */}
          {infoMessage && (
            <div className="mb-6 p-3.5 rounded-xl bg-fintech-greenSubtle border border-fintech-green/30 text-fintech-green text-xs">
              {infoMessage}
            </div>
          )}

          {/* Error Message */}
          {error && (
            <div className="mb-6 p-3.5 rounded-xl bg-fintech-redSubtle border border-fintech-red/30 text-fintech-red text-xs">
              {error}
            </div>
          )}

          {step === 'credentials' ? (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-mono uppercase text-[#A3A3A3] mb-1.5">
                  Email Address
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-[#737373] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full bg-[#1c1c1c] border border-[#2e2e2e] rounded-xl pl-10 pr-4 py-2.5 text-xs text-white focus:outline-none focus:border-white transition-colors font-mono"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-mono uppercase text-[#A3A3A3]">
                    Password
                  </label>
                  <Link to="/forgot-password" className="text-[11px] text-[#A3A3A3] hover:text-white transition-colors">
                    Forgot password?
                  </Link>
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#737373] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full bg-[#1c1c1c] border border-[#2e2e2e] rounded-xl pl-10 pr-10 py-2.5 text-xs text-white focus:outline-none focus:border-white transition-colors font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[#737373] hover:text-white"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 rounded-xl bg-white text-black font-bold text-xs uppercase tracking-wider hover:bg-white/90 transition-all flex items-center justify-center gap-2 shadow-[0_0_20px_rgba(255,255,255,0.15)] disabled:opacity-50 mt-2"
              >
                {loading ? (
                  <span>Sending Login OTP...</span>
                ) : (
                  <>
                    <span>Continue with Email OTP</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifyOtp} className="space-y-4">
              <div>
                <label className="block text-xs font-mono uppercase text-[#A3A3A3] mb-1.5">
                  6-Digit Login OTP
                </label>
                <div className="relative">
                  <ShieldCheck className="w-4 h-4 text-[#737373] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    required
                    autoFocus
                    placeholder="000000"
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    className="w-full bg-[#1c1c1c] border border-[#2e2e2e] rounded-xl pl-10 pr-4 py-3 text-base tracking-[0.4em] text-center text-white focus:outline-none focus:border-white transition-colors font-mono"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading || otp.length !== 6}
                className="w-full py-3 rounded-xl bg-white text-black font-bold text-xs uppercase tracking-wider hover:bg-white/90 transition-all flex items-center justify-center gap-2 shadow-[0_0_20px_rgba(255,255,255,0.15)] disabled:opacity-50 mt-2"
              >
                {loading ? (
                  <span>Verifying OTP...</span>
                ) : (
                  <>
                    <span>Verify & Sign In</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>

              <div className="flex items-center justify-between pt-2 text-xs">
                <button
                  type="button"
                  onClick={handleBackToCredentials}
                  className="text-[#A3A3A3] hover:text-white transition-colors"
                >
                  ← Back to Sign In
                </button>
                <button
                  type="button"
                  onClick={handleResendOtp}
                  disabled={resendCooldown > 0 || resending}
                  className="inline-flex items-center gap-1.5 text-white font-semibold hover:underline disabled:opacity-50 disabled:no-underline"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${resending ? 'animate-spin' : ''}`} />
                  {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend OTP'}
                </button>
              </div>
            </form>
          )}

          {/* Sign Up Link */}
          <div className="mt-6 text-center text-xs text-[#737373]">
            Don't have an account?{' '}
            <Link to="/register" className="text-white font-semibold hover:underline">
              Create account
            </Link>
          </div>
        </div>
      </div>

      {/* Minimal Footer */}
      <div className="text-center text-xs font-mono text-[#525252]">
        AURA Finance • 256-bit BCrypt + JWT Secure
      </div>
    </div>
  );
};
