import React from 'react';
import { Stack } from 'expo-router';

export default function TeacherLayout() {
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="attendance-menu" />
      <Stack.Screen name="attendance" />
      <Stack.Screen name="my-attendance" />
      <Stack.Screen name="admin-attendance" />
      <Stack.Screen name="marks" />
      <Stack.Screen name="salary" />
      <Stack.Screen name="payable-salary" />
      <Stack.Screen name="fees" />
      <Stack.Screen name="classes" />
      <Stack.Screen name="students" />
      <Stack.Screen name="exams" />
      <Stack.Screen name="study-materials" />
      <Stack.Screen name="assignments" />
      <Stack.Screen name="class-routine" />
    </Stack>
  );
}
