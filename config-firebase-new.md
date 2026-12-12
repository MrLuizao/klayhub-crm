// Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";
import { getAnalytics } from "firebase/analytics";
// TODO: Add SDKs for Firebase products that you want to use
// https://firebase.google.com/docs/web/setup#available-libraries

// Your web app's Firebase configuration
// For Firebase JS SDK v7.20.0 and later, measurementId is optional
const firebaseConfig = {
  apiKey: "AIzaSyCiMo2WKbx8MAPArijNH-3xcXYwwYrLkp4",
  authDomain: "klay-hub.firebaseapp.com",
  projectId: "klay-hub",
  storageBucket: "klay-hub.firebasestorage.app",
  messagingSenderId: "788972475713",
  appId: "1:788972475713:web:c38b379c845613a9d07dc0",
  measurementId: "G-W788WRRTJY"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const analytics = getAnalytics(app);