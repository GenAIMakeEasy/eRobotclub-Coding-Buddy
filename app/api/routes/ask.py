"""The student's two endpoints: submit a question (/ask) and poll for the result (/answer)."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, Request

from app.api.ask_service import handle_ask
from app.api.schemas import AnswerResponse, AskRequest, AskResponse, EconomyAnswerOut
from app.llm.economy import EconomyAnswer
from app.llm.pipeline import PipelineResult
from app.queue.manager import JobStatus, QueueFull
from app.schema.render import render_tree


router = APIRouter()


@router.post("/ask", response_model=AskResponse)
async def ask(payload: AskRequest, request: Request) -> AskResponse:
    state = request.app.state

    async def handler():
        return await handle_ask(state, payload)

    try:
        job = state.queue.submit(handler)
    except QueueFull:
        raise HTTPException(status_code=503, detail="busy, try again shortly")

    position = state.queue.position(job.id) or 1
    wait = state.queue.estimated_wait_seconds(job.id)
    return AskResponse(job_id=job.id, position=position, estimated_wait_seconds=list(wait) if wait else None)


@router.get("/answer/{job_id}", response_model=AnswerResponse)
async def get_answer(job_id: int, request: Request) -> AnswerResponse:
    state = request.app.state
    job = state.queue.get_job(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="unknown job")

    if job.status in (JobStatus.queued, JobStatus.running):
        position = state.queue.position(job_id)
        wait = state.queue.estimated_wait_seconds(job_id)
        return AnswerResponse(
            status=job.status.value,
            position=position,
            estimated_wait_seconds=list(wait) if wait else None,
        )

    if job.status == JobStatus.failed:
        return AnswerResponse(status="failed", error_message=job.error)

    if isinstance(job.result, EconomyAnswer):
        return AnswerResponse(status="done", economy=EconomyAnswerOut(**vars(job.result)))

    result: PipelineResult = job.result
    return AnswerResponse(
        status="done",
        answer=result.answer.model_dump(mode="json") if result.answer else None,
        render=render_tree(result.answer, result.errors) if result.answer else None,
        errors=[e.__dict__ for e in result.errors],
        fallback_notice=(
            "Switched to a backup AI model for this answer — the usual one was temporarily unavailable."
            if result.used_fallback
            else None
        ),
    )
