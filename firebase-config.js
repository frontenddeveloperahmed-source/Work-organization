/**
 * ============================================================================
 * إعدادات الاتصال بقاعدة بيانات Firebase والمصادقة (Firebase Configuration)
 * المشروع: work-organization-ad650
 * ============================================================================
 */
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth,
  signInWithEmailAndPassword,
  signOut,
  updatePassword,
  EmailAuthProvider,
  reauthenticateWithCredential
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore,
  doc,
  getDoc,
  setDoc
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyBRxuA5_St2d7p0rQXvQBNKyr8icbFf43g",
  authDomain: "work-organization-ad650.firebaseapp.com",
  projectId: "work-organization-ad650",
  storageBucket: "work-organization-ad650.firebasestorage.app",
  messagingSenderId: "685179008534",
  appId: "1:685179008534:web:f042d2ff0a207cc690a737",
  measurementId: "G-2NEVP6YQFN"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

export {
  auth,
  db,
  signInWithEmailAndPassword,
  signOut,
  updatePassword,
  EmailAuthProvider,
  reauthenticateWithCredential,
  doc,
  getDoc,
  setDoc
};