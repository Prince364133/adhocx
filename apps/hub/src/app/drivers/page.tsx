'use client';

import React from 'react';
import {
  DEFAULT_SHOWCASE_DRIVER_ID,
  MergedDriverView,
} from '../../components/merged/MergedDriverView';

export default function DriverDetailsPage() {
  return <MergedDriverView initialDriverId={DEFAULT_SHOWCASE_DRIVER_ID} />;
}
