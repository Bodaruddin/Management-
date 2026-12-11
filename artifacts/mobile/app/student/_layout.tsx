import React from 'react';
import { Stack } from 'expo-router';

export default function StudentLayout() {
  return (
    <Stack screenOptions={{ headerShown: false, animation: 'fade' }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="academics" />
      <Stack.Screen name="attendance" />
      <Stack.Screen name="results" options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="admit-card" options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="fees" options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="study-materials" options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="homework" options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="exam-schedule" options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="notices" options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="routine" options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="holidays" options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="leaderboard" options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="profile" />
      <Stack.Screen name="more" />
    </Stack>
  );
}
