import React, { useState, useRef, useEffect } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Alert,
  ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Svg, { Path } from 'react-native-svg';
import { colors, typography, shadows, radius } from '../theme';
import { TextInputField } from '../components/ui';
import { verifyFirebaseToken, loginWithEmail } from '../services/api';
import {
  auth,
  isFirebaseConfigured,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithCredential,
  sendPasswordResetEmail,
} from '../services/firebase';

let GoogleSignin = null;
let statusCodes = {};
try {
  const gModule = require('@react-native-google-signin/google-signin');
  GoogleSignin = gModule.GoogleSignin;
  statusCodes = gModule.statusCodes || {};
  if (GoogleSignin && typeof GoogleSignin.configure === 'function') {
    GoogleSignin.configure({
      webClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID,
    });
  }
} catch (e) {
  // Gracefully fallback when running inside Expo Go (lacks native RNGoogleSignin binary)
}

function BackArrowIcon({ size = 20, color = colors.textPrimary }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M15 18l-6-6 6-6"
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function GoogleBadgeIcon({ size = 20 }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
        fill="#4285F4"
      />
      <Path
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
        fill="#34A853"
      />
      <Path
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
        fill="#FBBC05"
      />
      <Path
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
        fill="#EA4335"
      />
    </Svg>
  );
}

export default function LoginScreen({ onLoginSuccess, route, navigation }) {
  const [isSignUp, setIsSignUp] = useState(Boolean(route?.params?.initialSignUp));

  useEffect(() => {
    if (route?.params?.initialSignUp !== undefined) {
      setIsSignUp(Boolean(route.params.initialSignUp));
    }
  }, [route?.params?.initialSignUp]);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const isAuthInProgress = useRef(false);

  const handleGoogleSuccess = async (idToken, googleUser = null, { skipLockCheck = false } = {}) => {
    if (!skipLockCheck) {
      if (isAuthInProgress.current) return;
      isAuthInProgress.current = true;
    }
    setLoading(true);
    try {
      if (isFirebaseConfigured() && auth) {
        const credential = GoogleAuthProvider.credential(idToken);
        const userCred = await signInWithCredential(auth, credential);
        const firebaseIdToken = await userCred.user.getIdToken();
        const res = await verifyFirebaseToken(
          firebaseIdToken,
          userCred.user.email || googleUser?.email,
          userCred.user.displayName || googleUser?.name,
          userCred.user.photoURL || googleUser?.photo
        );
        await AsyncStorage.setItem('fitscan_token', res.token);
        await AsyncStorage.setItem('fitscan_user', JSON.stringify(res.user));
        await onLoginSuccess(res.user);
      } else {
        if (!__DEV__) {
          Alert.alert(
            "Authentication Unavailable",
            "Authentication service is unavailable. Please check your internet connection or app configuration."
          );
          return;
        }
        const res = await verifyFirebaseToken(
          idToken,
          googleUser?.email,
          googleUser?.name,
          googleUser?.photo
        );
        await AsyncStorage.setItem('fitscan_token', res.token);
        await AsyncStorage.setItem('fitscan_user', JSON.stringify(res.user));
        await onLoginSuccess(res.user);
      }
    } catch (err) {
      console.warn('Google auth error:', err);
      Alert.alert('Google Sign-In Failed', err.message || 'Failed to authenticate');
    } finally {
      setLoading(false);
      setGoogleLoading(false);
      if (!skipLockCheck) {
        isAuthInProgress.current = false;
      }
    }
  };

  const handleForgotPassword = async () => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      Alert.alert(
        'Email Required',
        'Please enter your email address in the field above first, then tap Forgot Password.'
      );
      return;
    }

    if (!isFirebaseConfigured() || !auth) {
      if (!__DEV__) {
        Alert.alert(
          "Authentication Unavailable",
          "Authentication service is unavailable. Please check your internet connection or app configuration."
        );
        return;
      }
      Alert.alert(
        'Dev Mode',
        'Password reset is simulated in dev mode. You can sign in directly.'
      );
      return;
    }

    Alert.alert(
      'Reset / Set Password',
      `Send a password setup link to ${cleanEmail}?\n\nIf you originally signed up with Google, this link lets you set a password so you can also log in with email & password.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Send Link',
          onPress: async () => {
            setLoading(true);
            try {
              await sendPasswordResetEmail(auth, cleanEmail);
              Alert.alert(
                'Link Sent',
                `A password setup link has been sent to ${cleanEmail}.\n\nCheck your email (including spam/promotions) to set or reset your password. Once set, you can sign in with your email and password!`
              );
            } catch (err) {
              console.warn('Password reset error:', err);
              if (err.code === 'auth/user-not-found') {
                Alert.alert(
                  'No Account Found',
                  'No account was found with this email. Please sign up or continue with Google.'
                );
              } else if (err.code === 'auth/invalid-email') {
                Alert.alert('Invalid Email', 'Please enter a valid email address.');
              } else {
                Alert.alert('Reset Failed', err.message || 'Failed to send password reset email.');
              }
            } finally {
              setLoading(false);
            }
          },
        },
      ]
    );
  };

  const handleEmailAuth = async () => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      Alert.alert('Invalid Email', 'Please enter a valid email address.');
      return;
    }
    if (!password || password.length < 6) {
      Alert.alert('Invalid Password', 'Password must be at least 6 characters.');
      return;
    }

    if (isAuthInProgress.current) return;
    isAuthInProgress.current = true;
    setLoading(true);
    try {
      if (isFirebaseConfigured() && auth) {
        let userCred;
        if (isSignUp) {
          userCred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
        } else {
          userCred = await signInWithEmailAndPassword(auth, cleanEmail, password);
        }
        const idToken = await userCred.user.getIdToken();
        const res = await verifyFirebaseToken(
          idToken,
          cleanEmail,
          name.trim() || userCred.user.displayName || cleanEmail.split('@')[0],
          userCred.user.photoURL
        );
        await AsyncStorage.setItem('fitscan_token', res.token);
        await AsyncStorage.setItem('fitscan_user', JSON.stringify(res.user));
        await onLoginSuccess(res.user);
      } else {
        if (!__DEV__) {
          Alert.alert(
            "Authentication Unavailable",
            "Authentication service is unavailable. Please check your internet connection or app configuration."
          );
          return;
        }
        // Local dev fallback
        const res = await loginWithEmail(
          cleanEmail,
          name.trim() || cleanEmail.split('@')[0]
        );
        await AsyncStorage.setItem('fitscan_token', res.token);
        await AsyncStorage.setItem('fitscan_user', JSON.stringify(res.user));
        await onLoginSuccess(res.user);
      }
    } catch (err) {
      console.warn('Email auth error:', err);
      if (err.code === 'auth/invalid-credential' || err.code === 'auth/wrong-password') {
        Alert.alert(
          'Sign In Failed',
          'Invalid email or password.\n\nIf you previously logged in with Google SSO, you might not have set a password yet. Tap "Set Password via Email" to create one.',
          [
            { text: 'Try Again' },
            {
              text: 'Set Password via Email',
              onPress: () => handleForgotPassword(),
            },
          ]
        );
        return;
      } else if (err.code === 'auth/email-already-in-use') {
        Alert.alert(
          'Account Already Exists',
          `An account with ${cleanEmail} already exists (e.g. from Google Sign-In).\n\nWould you like us to send an email link to set a password so you can also log in with email?`,
          [
            {
              text: 'Sign In Instead',
              onPress: () => setIsSignUp(false),
            },
            {
              text: 'Set Password via Email',
              onPress: async () => {
                try {
                  setLoading(true);
                  await sendPasswordResetEmail(auth, cleanEmail);
                  Alert.alert(
                    'Link Sent',
                    `A link has been sent to ${cleanEmail}.\n\nFollow the instructions in the email to set your password, then return here to sign in with email & password!`
                  );
                  setIsSignUp(false);
                } catch (resetErr) {
                  Alert.alert('Error', resetErr.message || 'Failed to send email link.');
                } finally {
                  setLoading(false);
                }
              },
            },
            { text: 'Cancel', style: 'cancel' },
          ]
        );
        return;
      } else if (err.code === 'auth/user-not-found') {
        Alert.alert('Sign In Failed', 'No account found with this email. Please sign up or continue with Google.');
        return;
      }
      Alert.alert('Authentication Failed', err.message || 'Authentication failed');
    } finally {
      setLoading(false);
      isAuthInProgress.current = false;
    }
  };

  const handleGoogleAuth = async () => {
    if (isAuthInProgress.current || googleLoading) return;
    isAuthInProgress.current = true;
    setLoading(true);
    setGoogleLoading(true);
    try {
      if (Platform.OS === 'web' && isFirebaseConfigured() && auth) {
        const provider = new GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        const userCred = await signInWithPopup(auth, provider);
        const idToken = await userCred.user.getIdToken();
        const res = await verifyFirebaseToken(
          idToken,
          userCred.user.email,
          userCred.user.displayName,
          userCred.user.photoURL
        );
        await AsyncStorage.setItem('fitscan_token', res.token);
        await AsyncStorage.setItem('fitscan_user', JSON.stringify(res.user));
        await onLoginSuccess(res.user);
      } else {
        if (!GoogleSignin) {
          Alert.alert(
            'Expo Go Notice',
            'Native Google Sign-In requires an Android Development Build because standard Expo Go lacks Google Play native binaries.\n\nPlease sign in or sign up using Email & Password below.'
          );
          return;
        }
        await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
        const response = await GoogleSignin.signIn();
        const idToken = response.data?.idToken || response.idToken;
        const googleUser = response.data?.user || response.user;
        if (!idToken) {
          throw new Error('No ID token received from Google');
        }
        await handleGoogleSuccess(idToken, googleUser, { skipLockCheck: true });
      }
    } catch (err) {
      console.warn('Google auth error:', err);
      if (err.code === statusCodes?.SIGN_IN_CANCELLED) {
        // User cancelled the prompt
      } else if (err.code === statusCodes?.IN_PROGRESS) {
        // Sign in already in progress
      } else if (err.code === statusCodes?.PLAY_SERVICES_NOT_AVAILABLE) {
        Alert.alert('Google Play Services', 'Google Play Services are not available on this device.');
      } else if (
        err.message &&
        (err.message.includes('RNGoogleSignin') ||
          err.message.includes('TurboModuleRegistry') ||
          err.message.includes('null is not an object'))
      ) {
        Alert.alert(
          'Development Build Required',
          'Google Sign-In requires a standalone build. Please sign in with email or build with EAS.'
        );
      } else {
        Alert.alert('Google Sign-In Error', err.message || 'Failed to sign in with Google');
      }
    } finally {
      setLoading(false);
      setGoogleLoading(false);
      isAuthInProgress.current = false;
    }
  };

  const pendingPlanSummary = route?.params?.pendingPlanSummary || null;
  const isSubmitDisabled = loading || !email.trim() || !password;

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 12 : 0}
        style={styles.inner}
      >
        {navigation?.canGoBack() ? (
          <View style={styles.topNavBar}>
            <TouchableOpacity
              onPress={() => navigation.goBack()}
              style={styles.backBtn}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel="Go back"
            >
              <BackArrowIcon size={20} color={colors.textPrimary} />
              <Text style={styles.backBtnLabel}>Back</Text>
            </TouchableOpacity>
          </View>
        ) : null}
        <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
          <View style={styles.brand}>
            <Text style={styles.brandTitle}>CoreControl</Text>
            <Text style={styles.brandSubtitle}>Intelligent Nutrition & Fitness Tracking</Text>
          </View>

          {pendingPlanSummary ? (
            <View style={styles.planReadyBanner}>
              <View style={styles.planReadyHeader}>
                <View style={styles.planReadyDot} />
                <Text style={styles.planReadyTitle}>
                  Your {Math.round(pendingPlanSummary.target).toLocaleString()} kcal Plan is Ready
                </Text>
              </View>
              <Text style={styles.planReadySub}>
                {isSignUp
                  ? 'Create your account below — we will save your targets and prepare your daily meals.'
                  : 'Sign in below to save your custom targets and prepare your daily meals.'}
              </Text>
            </View>
          ) : null}

          <View style={styles.card}>
            {/* Google SSO Button */}
            <TouchableOpacity
              style={[styles.googleButton, loading && styles.buttonDisabled]}
              onPress={handleGoogleAuth}
              disabled={loading}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel="Continue with Google"
              accessibilityState={{ disabled: loading, busy: googleLoading }}
            >
              {googleLoading ? (
                <View style={styles.googleLoadingRow}>
                  <ActivityIndicator size="small" color={colors.textPrimary} />
                  <Text style={styles.googleLoadingText}>Signing in with Google...</Text>
                </View>
              ) : (
                <>
                  <View style={styles.googleIconWrapper}>
                    <GoogleBadgeIcon size={20} />
                  </View>
                  <Text style={styles.googleButtonText}>Continue with Google</Text>
                </>
              )}
            </TouchableOpacity>

            <View style={styles.dividerRow}>
              <View style={styles.dividerLine} />
              <Text style={styles.dividerText}>OR</Text>
              <View style={styles.dividerLine} />
            </View>

            {/* Email + Password Form */}
            {isSignUp && (
              <TextInputField
                label="Your Name"
                placeholder="Your name"
                value={name}
                onChangeText={setName}
                autoCapitalize="words"
                disabled={loading}
                accessibilityLabel="Your Name"
                containerStyle={styles.inputGroup}
                labelStyle={styles.label}
              />
            )}

            <TextInputField
              label="Email Address"
              placeholder="name@example.com"
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              value={email}
              onChangeText={setEmail}
              disabled={loading}
              accessibilityLabel="Email Address"
              containerStyle={styles.inputGroup}
              labelStyle={styles.label}
            />

            <View style={styles.inputGroup}>
              <View style={styles.labelRow}>
                <Text style={styles.label}>Password</Text>
                {!isSignUp && (
                  <TouchableOpacity
                    onPress={handleForgotPassword}
                    disabled={loading}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    accessibilityRole="button"
                    accessibilityLabel="Forgot password"
                  >
                    <Text style={styles.forgotPasswordText}>Forgot password?</Text>
                  </TouchableOpacity>
                )}
              </View>
              <TextInputField
                placeholder="Enter your password"
                secureTextEntry
                value={password}
                onChangeText={setPassword}
                disabled={loading}
                accessibilityLabel="Password"
                containerStyle={styles.passwordFieldContainer}
              />
            </View>

            <TouchableOpacity
              style={[styles.button, isSubmitDisabled && styles.buttonDisabled]}
              onPress={handleEmailAuth}
              disabled={isSubmitDisabled}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={isSignUp ? 'Create Account' : 'Sign In'}
              accessibilityState={{ disabled: isSubmitDisabled, busy: loading }}
            >
              {loading ? (
                <View style={styles.loadingBtnRow}>
                  <ActivityIndicator color={colors.textOnPrimary} />
                  {pendingPlanSummary ? (
                    <Text style={styles.buttonText}>Saving plan & creating meals...</Text>
                  ) : null}
                </View>
              ) : (
                <Text style={styles.buttonText}>{isSignUp ? 'Create Account' : 'Sign In'}</Text>
              )}
            </TouchableOpacity>

            {/* Switch Sign In / Sign Up */}
            <TouchableOpacity
              style={styles.switchButton}
              onPress={() => setIsSignUp(!isSignUp)}
              disabled={loading}
              accessibilityRole="button"
              accessibilityLabel={isSignUp ? 'Already have an account? Sign In' : "Don't have an account? Sign Up"}
            >
              <Text style={styles.switchText}>
                {isSignUp ? 'Already have an account? ' : "Don't have an account? "}
                <Text style={styles.switchHighlight}>{isSignUp ? 'Sign In' : 'Sign Up'}</Text>
              </Text>
            </TouchableOpacity>

            <Text style={styles.devHint}>
              {isFirebaseConfigured()
                ? 'Secured with Firebase Auth'
                : 'Dev mode active: instant local sign in'}
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  inner: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingVertical: 32,
  },
  topNavBar: {
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 4,
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    paddingHorizontal: 12,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.sm,
  },
  backBtnLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  planReadyBanner: {
    backgroundColor: colors.primaryLight,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    borderRadius: 16,
    padding: 14,
    marginBottom: 16,
  },
  planReadyHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
  },
  planReadyDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.primary,
  },
  planReadyTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.primary,
  },
  planReadySub: {
    fontSize: 12,
    lineHeight: 17,
    color: colors.textSecondary,
  },
  loadingBtnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  brand: {
    alignItems: 'center',
    marginBottom: 28,
  },
  brandTitle: {
    fontSize: 30,
    fontWeight: '700',
    fontFamily: typography.fontFamilyDisplay,
    color: colors.primary,
  },
  brandSubtitle: {
    fontSize: 14,
    color: colors.textSecondary,
    marginTop: 4,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: 24,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.md,
  },
  googleButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    minHeight: 48,
    paddingVertical: 12,
    paddingHorizontal: 16,
    marginBottom: 16,
    ...shadows.sm,
  },
  googleIconWrapper: {
    width: 22,
    height: 22,
    marginRight: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  googleButtonText: {
    color: colors.textPrimary,
    fontSize: 15,
    fontWeight: '600',
    letterSpacing: 0.2,
  },
  googleLoadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  googleLoadingText: {
    color: colors.textSecondary,
    fontSize: 14,
    fontWeight: '500',
  },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: colors.border,
  },
  dividerText: {
    color: colors.textSecondary,
    fontSize: 12,
    marginHorizontal: 12,
    fontWeight: '600',
  },
  inputGroup: {
    marginBottom: 14,
  },
  passwordFieldContainer: {
    marginBottom: 0,
  },
  labelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  forgotPasswordText: {
    fontSize: 12,
    color: colors.primary,
    fontWeight: '600',
  },
  button: {
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    minHeight: 48,
    paddingVertical: 14,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 8,
    ...shadows.primaryGlow,
  },
  buttonDisabled: {
    opacity: 0.55,
  },
  buttonText: {
    color: colors.textOnPrimary,
    fontSize: 16,
    fontWeight: 'bold',
  },
  switchButton: {
    marginTop: 14,
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  switchText: {
    color: colors.textSecondary,
    fontSize: 13,
  },
  switchHighlight: {
    color: colors.primary,
    fontWeight: 'bold',
  },
  devHint: {
    fontSize: 11,
    color: colors.textTertiary,
    textAlign: 'center',
    marginTop: 12,
  },
});
