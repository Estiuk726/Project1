import { appDeps } from '../../../../server/container';
import {
  handleCreateConnectionRequest,
  handleListConnectionRequests,
} from '../../../../server/handlers/social';

export function GET(request: Request): Promise<Response> {
  return handleListConnectionRequests(request, appDeps());
}

export function POST(request: Request): Promise<Response> {
  return handleCreateConnectionRequest(request, appDeps());
}
