import React, { useEffect, useState, useCallback, useMemo, createContext, useContext } from 'react';
import { SafeAreaView, StyleSheet, View, Text, TextInput, Button, FlatList, TouchableOpacity, Alert, Platform, ActivityIndicator } from 'react-native';
import MapView, { Marker, Polyline } from 'react-native-maps';
import * as Location from 'expo-location';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

// Types
type UserRole = 'driver' | 'rider';

interface UserProfile {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  rating: number;
}

interface RideRequest {
  id: string;
  riderId: string;
  driverId?: string;
  origin: { latitude: number; longitude: number };
  destination: { latitude: number; longitude: number };
  scheduledTime: string; // ISO string
  status: 'pending' | 'matched' | 'completed' | 'cancelled';
  fare: number;
}

interface Message {
  id: string;
  senderId: string;
  receiverId: string;
  content: string;
  timestamp: string; // ISO string
}

interface PaymentMethod {
  id: string;
  type: 'card' | 'paypal' | 'applepay' | 'googlepay';
  last4?: string;
  expiry?: string;
}

interface Payment {
  id: string;
  rideId: string;
  amount: number;
  methodId: string;
  status: 'pending' | 'completed' | 'failed';
}

interface Rating {
  id: string;
  rideId: string;
  raterId: string;
  rateeId: string;
  score: number; // 1-5
  comment?: string;
}

// Contexts for global state management
interface AuthContextType {
  user: UserProfile | null;
  token: string | null;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
  register: (name: string, email: string, password: string, role: UserRole) => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
};

interface RideContextType {
  rideRequests: RideRequest[];
  createRideRequest: (origin: { latitude: number; longitude: number }, destination: { latitude: number; longitude: number }, scheduledTime: string) => Promise<void>;
  cancelRideRequest: (rideId: string) => Promise<void>;
  refreshRideRequests: () => Promise<void>;
}

const RideContext = createContext<RideContextType | undefined>(undefined);

const useRide = () => {
  const context = useContext(RideContext);
  if (!context) throw new Error('useRide must be used within RideProvider');
  return context;
};

interface MessagingContextType {
  messages: Message[];
  sendMessage: (receiverId: string, content: string) => Promise<void>;
  refreshMessages: () => Promise<void>;
}

const MessagingContext = createContext<MessagingContextType | undefined>(undefined);

const useMessaging = () => {
  const context = useContext(MessagingContext);
  if (!context) throw new Error('useMessaging must be used within MessagingProvider');
  return context;
};

interface PaymentContextType {
  paymentMethods: PaymentMethod[];
  payments: Payment[];
  addPaymentMethod: (method: PaymentMethod) => Promise<void>;
  processPayment: (rideId: string, methodId: string, amount: number) => Promise<void>;
  refreshPayments: () => Promise<void>;
}

const PaymentContext = createContext<PaymentContextType | undefined>(undefined);

const usePayment = () => {
  const context = useContext(PaymentContext);
  if (!context) throw new Error('usePayment must be used within PaymentProvider');
  return context;
};

// API base URL
const API_BASE_URL = 'https://your-backend-api.example.com/api';

// Helper for API calls with auth token
async function apiFetch<T>(endpoint: string, token: string | null, options: RequestInit = {}): Promise<T> {
  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...options.headers,
  };
  const response = await fetch(`${API_BASE_URL}${endpoint}`, { ...options, headers });
  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`API error: ${response.status} ${errorText}`);
  }
  return response.json();
}

// AuthProvider implementation
const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(false);

  const login = useCallback(async (email: string, password: string) => {
    setLoading(true);
    try {
      const data = await apiFetch<{ token: string; user: UserProfile }>('/auth/login', null, {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setToken(data.token);
      setUser(data.user);
    } finally {
      setLoading(false);
    }
  }, []);

  const logout = useCallback(() => {
    setToken(null);
    setUser(null);
  }, []);

  const register = useCallback(async (name: string, email: string, password: string, role: UserRole) => {
    setLoading(true);
    try {
      await apiFetch('/auth/register', null, {
        method: 'POST',
        body: JSON.stringify({ name, email, password, role }),
      });
      // Auto-login after registration
      await login(email, password);
    } finally {
      setLoading(false);
    }
  }, [login]);

  const value = useMemo(() => ({ user, token, login, logout, register }), [user, token, login, logout, register]);

  if (loading) {
    return (
      <SafeAreaView style={styles.centered}>
        <ActivityIndicator size="large" />
      </SafeAreaView>
    );
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

// RideProvider implementation
const RideProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { token } = useAuth();
  const [rideRequests, setRideRequests] = useState<RideRequest[]>([]);
  const [loading, setLoading] = useState<boolean>(false);

  const refreshRideRequests = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const data = await apiFetch<RideRequest[]>('/rides', token);
      setRideRequests(data);
    } catch (e) {
      Alert.alert('Error', `Failed to load rides: ${(e as Error).message}`);
    } finally {
      setLoading(false);
    }
  }, [token]);

  const createRideRequest = useCallback(
    async (origin: { latitude: number; longitude: number }, destination: { latitude: number; longitude: number }, scheduledTime: string) => {
      if (!token) return;
      setLoading(true);
      try {
        await apiFetch('/rides', token, {
          method: 'POST',
          body: JSON.stringify({ origin, destination, scheduledTime }),
        });
        await refreshRideRequests();
      } catch (e) {
        Alert.alert('Error', `Failed to create ride request: ${(e as Error).message}`);
      } finally {
        setLoading(false);
      }
    },
    [token, refreshRideRequests]
  );

  const cancelRideRequest = useCallback(
    async (rideId: string) => {
      if (!token) return;
      setLoading(true);
      try {
        await apiFetch(`/rides/${rideId}`, token, { method: 'DELETE' });
        await refreshRideRequests();
      } catch (e) {
        Alert.alert('Error', `Failed to cancel ride: ${(e as Error).message}`);
      } finally {
        setLoading(false);
      }
    },
    [token, refreshRideRequests]
  );

  useEffect(() => {
    refreshRideRequests();
  }, [refreshRideRequests]);

  const value = useMemo(() => ({ rideRequests, createRideRequest, cancelRideRequest, refreshRideRequests }), [rideRequests, createRideRequest, cancelRideRequest, refreshRideRequests]);

  if (loading) {
    return (
      <SafeAreaView style={styles.centered}>
        <ActivityIndicator size="large" />
      </SafeAreaView>
    );
  }

  return <RideContext.Provider value={value}>{children}</RideContext.Provider>;
};

// MessagingProvider implementation
const MessagingProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { token, user } = useAuth();
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState<boolean>(false);

  const refreshMessages = useCallback(async () => {
    if (!token || !user) return;
    setLoading(true);
    try {
      const data = await apiFetch<Message[]>(`/messages?userId=${user.id}`, token);
      setMessages(data);
    } catch (e) {
      Alert.alert('Error', `Failed to load messages: ${(e as Error).message}`);
    } finally {
      setLoading(false);
    }
  }, [token, user]);

  const sendMessage = useCallback(
    async (receiverId: string, content: string) => {
      if (!token || !user) return;
      setLoading(true);
      try {
        await apiFetch('/messages', token, {
          method: 'POST',
          body: JSON.stringify({ senderId: user.id, receiverId, content }),
        });
        await refreshMessages();
      } catch (e) {
        Alert.alert('Error', `Failed to send message: ${(e as Error).message}`);
      } finally {
        setLoading(false);
      }
    },
    [token, user, refreshMessages]
  );

  useEffect(() => {
    refreshMessages();
  }, [refreshMessages]);

  const value = useMemo(() => ({ messages, sendMessage, refreshMessages }), [messages, sendMessage, refreshMessages]);

  if (loading) {
    return (
      <SafeAreaView style={styles.centered}>
        <ActivityIndicator size="large" />
      </SafeAreaView>
    );
  }

  return <MessagingContext.Provider value={value}>{children}</MessagingContext.Provider>;
};

// PaymentProvider implementation
const PaymentProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { token } = useAuth();
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [loading, setLoading] = useState<boolean>(false);

  const refreshPayments = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const methods = await apiFetch<PaymentMethod[]>('/payments/methods', token);
      const paymentsData = await apiFetch<Payment[]>('/payments', token);
      setPaymentMethods(methods);
      setPayments(paymentsData);
    } catch (e) {
      Alert.alert('Error', `Failed to load payments: ${(e as Error).message}`);
    } finally {
      setLoading(false);
    }
  }, [token]);

  const addPaymentMethod = useCallback(
    async (method: PaymentMethod) => {
      if (!token) return;
      setLoading(true);
      try {
        await apiFetch('/payments/methods', token, {
          method: 'POST',
          body: JSON.stringify(method),
        });
        await refreshPayments();
      } catch (e) {
        Alert.alert('Error', `Failed to add payment method: ${(e as Error).message}`);
      } finally {
        setLoading(false);
      }
    },
    [token, refreshPayments]
  );

  const processPayment = useCallback(
    async (rideId: string, methodId: string, amount: number) => {
      if (!token) return;
      setLoading(true);
      try {
        await apiFetch('/payments/process', token, {
          method: 'POST',
          body: JSON.stringify({ rideId, methodId, amount }),
        });
        await refreshPayments();
      } catch (e) {
        Alert.alert('Error', `Failed to process payment: ${(e as Error).message}`);
      } finally {
        setLoading(false);
      }
    },
    [token, refreshPayments]
  );

  useEffect(() => {
    refreshPayments();
  }, [refreshPayments]);

  const value = useMemo(() => ({ paymentMethods, payments, addPaymentMethod, processPayment, refreshPayments }), [paymentMethods, payments, addPaymentMethod, processPayment, refreshPayments]);

  if (loading) {
    return (
      <SafeAreaView style={styles.centered}>
        <ActivityIndicator size="large" />
      </SafeAreaView>
    );
  }

  return <PaymentContext.Provider value={value}>{children}</PaymentContext.Provider>;
};

// Components

// Registration and Login Screen
const AuthScreen: React.FC = () => {
  const { login, register } = useAuth();
  const [isRegistering, setIsRegistering] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('rider');
  const [loading, setLoading] = useState(false);

  const onSubmit = async () => {
    setLoading(true);
    try {
      if (isRegistering) {
        await register(name, email, password, role);
      } else {
        await login(email, password);
      }
    } catch (e) {
      Alert.alert('Error', (e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <Text style={styles.title}>{isRegistering ? 'Register' : 'Login'}</Text>
      {isRegistering && (
        <>
          <TextInput placeholder="Name" style={styles.input} value={name} onChangeText={setName} autoCapitalize="words" />
          <View style={styles.roleSelector}>
            <TouchableOpacity onPress={() => setRole('rider')} style={[styles.roleButton, role === 'rider' && styles.roleButtonSelected]}>
              <Text style={role === 'rider' ? styles.roleTextSelected : styles.roleText}>Rider</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setRole('driver')} style={[styles.roleButton, role === 'driver' && styles.roleButtonSelected]}>
              <Text style={role === 'driver' ? styles.roleTextSelected : styles.roleText}>Driver</Text>
            </TouchableOpacity>
          </View>
        </>
      )}
      <TextInput placeholder="Email" style={styles.input} value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" />
      <TextInput placeholder="Password" style={styles.input} value={password} onChangeText={setPassword} secureTextEntry />
      <Button title={loading ? 'Please wait...' : isRegistering ? 'Register' : 'Login'} onPress={onSubmit} disabled={loading} />
      <TouchableOpacity onPress={() => setIsRegistering(!isRegistering)} style={styles.switchAuth}>
        <Text style={styles.switchAuthText}>{isRegistering ? 'Already have an account? Login' : "Don't have an account? Register"}</Text>
      </TouchableOpacity>
    </SafeAreaView>
  );
};

// Ride Request Screen
const RideRequestScreen: React.FC = () => {
  const { createRideRequest, rideRequests, cancelRideRequest } = useRide();
  const { user } = useAuth();
  const [origin, setOrigin] = useState<{ latitude: number; longitude: number } | null>(null);
  const [destination, setDestination] = useState<{ latitude: number; longitude: number } | null>(null);
  const [scheduledTime, setScheduledTime] = useState<string>(new Date().toISOString());
  const [locationPermission, setLocationPermission] = useState<boolean | null>(null);

  useEffect(() => {
    (async () => {
      const { status } = await Location.requestForegroundPermissionsAsync();
      setLocationPermission(status === 'granted');
      if (status === 'granted') {
        const loc = await Location.getCurrentPositionAsync({});
        setOrigin({ latitude: loc.coords.latitude, longitude: loc.coords.longitude });
      }
    })();
  }, []);

  const onCreateRide = async () => {
    if (!origin || !destination) {
      Alert.alert('Error', 'Please specify both origin and destination.');
      return;
    }
    await createRideRequest(origin, destination, scheduledTime);
    setDestination(null);
  };

  return (
    <SafeAreaView style={styles.container}>
      <Text style={styles.title}>Create Ride Request</Text>
      <View style={styles.mapContainer}>
        <MapView
          style={styles.map}
          initialRegion={{
            latitude: origin?.latitude ?? 37.78825,
            longitude: origin?.longitude ?? -122.4324,
            latitudeDelta: 0.05,
            longitudeDelta: 0.05,
          }}
          onPress={(e) => setDestination(e.nativeEvent.coordinate)}
        >
          {origin && <Marker coordinate={origin} title="Origin" pinColor="green" />}
          {destination && <Marker coordinate={destination} title="Destination" pinColor="red" />}
          {origin && destination && <Polyline coordinates={[origin, destination]} strokeColor="#0000FF" strokeWidth={3} />}
        </MapView>
      </View>
      <Button title="Set Destination by tapping map" disabled />
      <Button title="Request Ride" onPress={onCreateRide} disabled={!origin || !destination} />
      <Text style={styles.subtitle}>Your Ride Requests</Text>
      <FlatList
        data={rideRequests.filter((r) => r.riderId === user?.id)}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <View style={styles.rideItem}>
            <Text>From: {item.origin.latitude.toFixed(3)}, {item.origin.longitude.toFixed(3)}</Text>
            <Text>To: {item.destination.latitude.toFixed(3)}, {item.destination.longitude.toFixed(3)}</Text>
            <Text>Scheduled: {new Date(item.scheduledTime).toLocaleString()}</Text>
            <Text>Status: {item.status}</Text>
            <Button title="Cancel" onPress={() => cancelRideRequest(item.id)} disabled={item.status !== 'pending'} />
          </View>
        )}
        ListEmptyComponent={<Text>No ride requests found.</Text>}
      />
    </SafeAreaView>
  );
};

// Messaging Screen
const MessagingScreen: React.FC = () => {
  const { messages, sendMessage } = useMessaging();
  const { user } = useAuth();
  const [receiverId, setReceiverId] = useState('');
  const [content, setContent] = useState('');

  const onSend = async () => {
    if (!receiverId || !content) {
      Alert.alert('Error', 'Please enter receiver ID and message content.');
      return;
    }
    await sendMessage(receiverId, content);
    setContent('');
  };

  return (
    <SafeAreaView style={styles.container}>
      <Text style={styles.title}>Messages</Text>
      <FlatList
        data={messages.filter((m) => m.senderId === user?.id || m.receiverId === user?.id).sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <View style={[styles.messageItem, item.senderId === user?.id ? styles.messageSent : styles.messageReceived]}>
            <Text>{item.content}</Text>
            <Text style={styles.messageTimestamp}>{new Date(item.timestamp).toLocaleString()}</Text>
          </View>
        )}
        ListEmptyComponent={<Text>No messages yet.</Text>}
      />
      <TextInput placeholder="Receiver ID" style={styles.input} value={receiverId} onChangeText={setReceiverId} autoCapitalize="none" />
      <TextInput placeholder="Message" style={styles.input} value={content} onChangeText={setContent} multiline />
      <Button title="Send" onPress={onSend} />
    </SafeAreaView>
  );
};

// Payment Screen
const PaymentScreen: React.FC = () => {
  const { paymentMethods, addPaymentMethod, processPayment } = usePayment();
  const { rideRequests } = useRide();
  const { user } = useAuth();
  const [selectedRideId, setSelectedRideId] = useState<string | null>(null);
  const [selectedMethodId, setSelectedMethodId] = useState<string | null>(null);
  const [amount, setAmount] = useState<string>('');

  const onAddCard = async () => {
    // For demo, add a dummy card
    const newMethod: PaymentMethod = { id: `card_${Date.now()}`, type: 'card', last4: '4242', expiry: '12/25' };
    await addPaymentMethod(newMethod);
  };

  const onPay = async () => {
    if (!selectedRideId || !selectedMethodId || !amount) {
      Alert.alert('Error', 'Please select ride, payment method and enter amount.');
      return;
    }
    const amt = parseFloat(amount);
    if (isNaN(amt) || amt <= 0) {
      Alert.alert('Error', 'Invalid amount.');
      return;
    }
    await processPayment(selectedRideId, selectedMethodId, amt);
    setAmount('');
  };

  return (
    <SafeAreaView style={styles.container}>
      <Text style={styles.title}>Payments</Text>
      <Text style={styles.subtitle}>Select Ride</Text>
      <FlatList
        data={rideRequests.filter((r) => r.riderId === user?.id && r.status === 'completed')}
        keyExtractor={(item) => item.id}
        horizontal
        renderItem={({ item }) => (
          <TouchableOpacity
            style={[styles.paymentRideItem, selectedRideId === item.id && styles.paymentRideItemSelected]}
            onPress={() => setSelectedRideId(item.id)}
          >
            <Text>Ride to {item.destination.latitude.toFixed(3)}, {item.destination.longitude.toFixed(3)}</Text>
            <Text>Fare: ${item.fare.toFixed(2)}</Text>
          </TouchableOpacity>
        )}
        ListEmptyComponent={<Text>No completed rides available.</Text>}
      />
      <Text style={styles.subtitle}>Payment Methods</Text>
      <FlatList
        data={paymentMethods}
        keyExtractor={(item) => item.id}
        horizontal
        renderItem={({ item }) => (
          <TouchableOpacity
            style={[styles.paymentMethodItem, selectedMethodId === item.id && styles.paymentMethodItemSelected]}
            onPress={() => setSelectedMethodId(item.id)}
          >
            <Text>{item.type.toUpperCase()} {item.last4 ? `****${item.last4}` : ''}</Text>
          </TouchableOpacity>
        )}
        ListEmptyComponent={<Text>No payment methods added.</Text>}
      />
      <Button title="Add Dummy Card" onPress={onAddCard} />
      <TextInput
        placeholder="Amount"
        style={styles.input}
        value={amount}
        onChangeText={setAmount}
        keyboardType="decimal-pad"
      />
      <Button title="Pay" onPress={onPay} disabled={!selectedRideId || !selectedMethodId || !amount} />
    </SafeAreaView>
  );
};

// Main App Navigator
const App: React.FC = () => {
  const { user, logout } = useAuth();
  const [currentScreen, setCurrentScreen] = useState<'auth' | 'ride' | 'messages' | 'payments'>('auth');

  useEffect(() => {
    if (user) {
      setCurrentScreen('ride');
    } else {
      setCurrentScreen('auth');
    }
  }, [user]);

  if (currentScreen === 'auth') {
    return <AuthScreen />;
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaView style={styles.container}>
        <View style={styles.navbar}>
          <TouchableOpacity onPress={() => setCurrentScreen('ride')} style={styles.navButton}>
            <Text style={currentScreen === 'ride' ? styles.navButtonSelected : styles.navButtonText}>Rides</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setCurrentScreen('messages')} style={styles.navButton}>
            <Text style={currentScreen === 'messages' ? styles.navButtonSelected : styles.navButtonText}>Messages</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setCurrentScreen('payments')} style={styles.navButton}>
            <Text style={currentScreen === 'payments' ? styles.navButtonSelected : styles.navButtonText}>Payments</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={logout} style={styles.navButton}>
            <Text style={styles.navButtonText}>Logout</Text>
          </TouchableOpacity>
        </View>
        <View style={styles.screenContainer}>
          {currentScreen === 'ride' && <RideRequestScreen />}
          {currentScreen === 'messages' && <MessagingScreen />}
          {currentScreen === 'payments' && <PaymentScreen />}
        </View>
      </SafeAreaView>
    </GestureHandlerRootView>
  );
};

// Root component wrapping all providers
const Root: React.FC = () => (
  <AuthProvider>
    <RideProvider>
      <MessagingProvider>
        <PaymentProvider>
          <App />
        </PaymentProvider>
      </MessagingProvider>
    </RideProvider>
  </AuthProvider>
);

// Styles
const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 16,
    backgroundColor: '#fff',
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  title: {
    fontSize: 24,
    fontWeight: '700',
    marginBottom: 12,
  },
  subtitle: {
    fontSize: 18,
    fontWeight: '600',
    marginTop: 16,
    marginBottom: 8,
  },
  input: {
    borderWidth: 1,
    borderColor: '#ccc',
    borderRadius: 6,
    padding: 8,
    marginBottom: 12,
  },
  roleSelector: {
    flexDirection: 'row',
    marginBottom: 12,
  },
  roleButton: {
    flex: 1,
    padding: 10,
    borderWidth: 1,
    borderColor: '#007AFF',
    borderRadius: 6,
    marginHorizontal: 4,
    alignItems: 'center',
  },
  roleButtonSelected: {
    backgroundColor: '#007AFF',
  },
  roleText: {
    color: '#007AFF',
    fontWeight: '600',
  },
  roleTextSelected: {
    color: '#fff',
    fontWeight: '600',
  },
  switchAuth: {
    marginTop: 12,
    alignItems: 'center',
  },
  switchAuthText: {
    color: '#007AFF',
  },
  mapContainer: {
    height: 200,
    marginBottom: 12,
    borderRadius: 6,
    overflow: 'hidden',
  },
  map: {
    flex: 1,
  },
  rideItem: {
    padding: 12,
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 6,
    marginBottom: 8,
  },
  messageItem: {
    padding: 10,
    borderRadius: 8,
    marginVertical: 4,
    maxWidth: '80%',
  },
  messageSent: {
    backgroundColor: '#DCF8C6',
    alignSelf: 'flex-end',
  },
  messageReceived: {
    backgroundColor: '#ECECEC',
    alignSelf: 'flex-start',
  },
  messageTimestamp: {
    fontSize: 10,
    color: '#666',
    marginTop: 4,
  },
  navbar: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderColor: '#ddd',
    backgroundColor: '#f9f9f9',
  },
  navButton: {
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  navButtonText: {
    fontSize: 16,
    color: '#007AFF',
  },
  navButtonSelected: {
    fontSize: 16,
    color: '#007AFF',
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
  screenContainer: {
    flex: 1,
  },
  paymentRideItem: {
    padding: 10,
    borderWidth: 1,
    borderColor: '#007AFF',
    borderRadius: 6,
    marginRight: 8,
  },
  paymentRideItemSelected: {
    backgroundColor: '#007AFF',
  },
  paymentMethodItem: {
    padding: 10,
    borderWidth: 1,
    borderColor: '#007AFF',
    borderRadius: 6,
    marginRight: 8,
  },
  paymentMethodItemSelected: {
    backgroundColor: '#007AFF',
  },
});

export default Root;