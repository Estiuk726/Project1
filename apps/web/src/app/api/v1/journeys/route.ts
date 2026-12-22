import { appDeps } from '../../../../server/container';
import { handleCreateTrip, handleListTrips } from '../../../../server/handlers/travel';

export function GET(request: Request): Promise<Response> {
  return handleListTrips(request, appDeps());
}

export function POST(request: Request): Promise<Response> {
  return handleCreateTrip(request, appDeps());
}
