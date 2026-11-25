import React, { useState, useRef } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Alert,
  ScrollView,
  Image,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { colors } from '../theme';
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

export default function LoginScreen({ onLoginSuccess }) {
  const [isSignUp, setIsSignUp] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [googleIconFailed, setGoogleIconFailed] = useState(false);
  const isAuthInProgress = useRef(false);

  const handleGoogleSuccess = async (idToken, googleUser = null) => {
    if (isAuthInProgress.current) return;
    isAuthInProgress.current = true;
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
        onLoginSuccess(res.user);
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
        onLoginSuccess(res.user);
      }
    } catch (err) {
      console.warn('Google auth error:', err);
      Alert.alert('Google Sign-In Failed', err.message || 'Failed to authenticate');
    } finally {
      setLoading(false);
      setGoogleLoading(false);
      isAuthInProgress.current = false;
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
        onLoginSuccess(res.user);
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
        onLoginSuccess(res.user);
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
    }
  };

  const handleGoogleAuth = async () => {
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
        onLoginSuccess(res.user);
      } else {
        if (!GoogleSignin) {
          Alert.alert(
            'Expo Go Notice',
            'Native Google Sign-In requires an Android Development Build because standard Expo Go lacks Google Play native binaries.\n\nPlease sign in or sign up using Email & Password below.'
          );
          setLoading(false);
          setGoogleLoading(false);
          return;
        }
        await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
        const response = await GoogleSignin.signIn();
        const idToken = response.data?.idToken || response.idToken;
        const googleUser = response.data?.user || response.user;
        if (!idToken) {
          throw new Error('No ID token received from Google');
        }
        await handleGoogleSuccess(idToken, googleUser);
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
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.inner}
      >
        <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
          <View style={styles.brand}>
            <Text style={styles.brandTitle}>CoreControl</Text>
            <Text style={styles.brandSubtitle}>Intelligent Nutrition & Fitness Tracking</Text>
          </View>

          <View style={styles.card}>
            {/* Google SSO Button */}
            <TouchableOpacity
              style={styles.googleButton}
              onPress={handleGoogleAuth}
              disabled={loading}
              activeOpacity={0.85}
            >
              {googleLoading ? (
                <View style={styles.googleLoadingRow}>
                  <ActivityIndicator size="small" color="#1F1F1F" />
                  <Text style={styles.googleLoadingText}>Signing in with Google...</Text>
                </View>
              ) : (
                <>
                  <View style={styles.googleIconWrapper}>
                    {googleIconFailed ? (
                      <Text style={styles.fallbackGoogleText}>G</Text>
                    ) : (
                      <Image
                        source={{ uri: 'https://developers.google.com/identity/images/g-logo.png' }}
                        style={styles.googleLogo}
                        resizeMode="contain"
                        onError={() => setGoogleIconFailed(true)}
                      />
                    )}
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
              <View style={styles.inputGroup}>
                <Text style={styles.label}>Your Name</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Sahil Garg"
                  placeholderTextColor="#6e7681"
                  value={name}
                  onChangeText={setName}
                  autoCapitalize="words"
                  disabled={loading}
                />
              </View>
            )}

            <View style={styles.inputGroup}>
              <Text style={styles.label}>Email Address</Text>
              <TextInput
                style={styles.input}
                placeholder="name@example.com"
                placeholderTextColor="#6e7681"
                keyboardType="email-address"
                autoCapitalize="none"
                value={email}
                onChangeText={setEmail}
                disabled={loading}
              />
            </View>

            <View style={styles.inputGroup}>
              <View style={styles.labelRow}>
                <Text style={styles.label}>Password</Text>
                {!isSignUp && (
                  <TouchableOpacity
                    onPress={handleForgotPassword}
                    disabled={loading}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Text style={styles.forgotPasswordText}>Forgot password?</Text>
                  </TouchableOpacity>
                )}
              </View>
              <TextInput
                style={styles.input}
                placeholder="••••••••"
                placeholderTextColor="#6e7681"
                secureTextEntry
                value={password}
                onChangeText={setPassword}
                disabled={loading}
              />
            </View>

            <TouchableOpacity
              style={styles.button}
              onPress={handleEmailAuth}
              disabled={loading || !email.trim() || !password}
              activeOpacity={0.8}
            >
              {loading ? (
                <ActivityIndicator color="#221803" />
              ) : (
                <Text style={styles.buttonText}>{isSignUp ? 'Create Account' : 'Sign In'}</Text>
              )}
            </TouchableOpacity>

            {/* Switch Sign In / Sign Up */}
            <TouchableOpacity
              style={styles.switchButton}
              onPress={() => setIsSignUp(!isSignUp)}
              disabled={loading}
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
  brand: {
    alignItems: 'center',
    marginBottom: 28,
  },
  brandIcon: {
    fontSize: 48,
    marginBottom: 8,
  },
  brandTitle: {
    fontSize: 28,
    fontWeight: 'bold',
    color: colors.primary,
  },
  brandSubtitle: {
    fontSize: 14,
    color: colors.textSecondary,
    marginTop: 4,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: 24,
    borderWidth: 1,
    borderColor: colors.border,
  },
  googleButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 10,
    paddingVertical: 13,
    paddingHorizontal: 16,
    marginBottom: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.15,
    shadowRadius: 3,
    elevation: 2,
  },
  googleIconWrapper: {
    width: 22,
    height: 22,
    marginRight: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  googleLogo: {
    width: 20,
    height: 20,
  },
  fallbackGoogleText: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#4285F4',
  },
  googleButtonText: {
    color: '#1F1F1F',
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
    color: '#4B5563',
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
  input: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.textPrimary,
    fontSize: 15,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  button: {
    backgroundColor: colors.primary,
    borderRadius: 8,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 8,
  },
  buttonText: {
    color: colors.textOnPrimary,
    fontSize: 16,
    fontWeight: 'bold',
  },
  switchButton: {
    marginTop: 18,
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
    marginTop: 16,
  },
});
