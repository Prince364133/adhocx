import { PrismaClient } from '@prisma/client';
import * as jwt from 'jsonwebtoken';

const prisma = new PrismaClient();
const JWT_SECRET = process.env.JWT_SECRET || '';
if (!JWT_SECRET) {
  throw new Error('Set JWT_SECRET env var before running test-retry-flow.ts');
}
const API_BASE = 'http://localhost:7001/api/v1';

async function main() {
  console.log('=== Testing 3-Retry Dispatch Flow ===\n');

  // Get a test user for authentication
  const user = await prisma.user.findFirst({
    where: { role: 'CORPORATE_ADMIN' },
  });

  if (!user) {
    console.log('No corporate admin user found');
    return;
  }

  console.log(`Using user: ${user.fullName} (${user.id})`);

  // Generate JWT token
  const token = jwt.sign(
    { 
      sub: user.id,
      id: user.id,
      role: user.role,
      corporateTenantId: user.corporateTenantId,
    },
    JWT_SECRET,
    { expiresIn: '1h' }
  );

  // Create a test booking
  const bookingData = {
    tenantId: user.corporateTenantId,
    bookings: [{
      vehicleType: 'SEDAN',
      quantity: 1,
      pickupLocation: {
        latitude: 17.3932973,
        longitude: 78.4641265,
        address: 'Test Pickup Location',
      },
      dropLocation: {
        latitude: 17.3380433,
        longitude: 78.5410737,
        address: 'Test Drop Location',
      },
      reportingTime: new Date().toISOString(),
      isScheduled: false,
      passengers: 1,
    }],
  };

  console.log('Creating test booking...');
  const response = await fetch(`${API_BASE}/corporate/custom-bookings/bookings`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`,
    },
    body: JSON.stringify(bookingData),
  });

  const result: any = await response.json();
  console.log('Booking created:', JSON.stringify(result, null, 2));

  if (result.success && result.data?.results?.[0]?.success) {
    const requirementId = result.data.results[0].requirement.id;
    console.log(`\nRequirement ID: ${requirementId}`);
    console.log('Monitoring dispatch attempts...');
    
    // Monitor the requirement status for 30 seconds
    for (let i = 0; i < 6; i++) {
      await new Promise((resolve) => setTimeout(resolve, 5000));
      
      const requirement = await prisma.requirement.findUnique({
        where: { id: requirementId },
        include: { offers: true },
      });
      
      console.log(`\n[${i * 5 + 5}s] Status: ${requirement?.status}`);
      console.log(`  Dispatch Attempt: ${requirement?.dispatchAttempt}`);
      console.log(`  Dispatch Waves: ${requirement?.dispatchWaves}`);
      console.log(`  Offers: ${requirement?.offers?.length || 0}`);
      console.log(`  Manual Queue At: ${requirement?.manualQueueAt}`);
      
      if (requirement?.status === 'NO_DRIVER_AVAILABLE') {
        console.log('\n✅ Requirement marked as NO_DRIVER_AVAILABLE after 3 attempts!');
        break;
      }
    }
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
