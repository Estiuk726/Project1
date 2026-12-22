import { appDeps } from '../../../../../server/container';
import { handleDeleteTrip, handleGetTrip } from '../../../../../server/handlers/travel';

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  return handleGetTrip(request, appDeps(), id);
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  return handleDeleteTrip(request, appDeps(), id);
}
