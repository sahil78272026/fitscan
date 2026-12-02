import { useContext } from 'react';
import {
  SubscriptionContext,
  FAIL_CLOSED_FALLBACK_SUBSCRIPTION,
} from '../context/SubscriptionContext';

export function useSubscription(_userProp = null) {
  const context = useContext(SubscriptionContext);
  return context || FAIL_CLOSED_FALLBACK_SUBSCRIPTION;
}

export default useSubscription;
