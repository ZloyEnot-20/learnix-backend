import { asyncHandler } from "../utils/asyncHandler.js"
import * as leadService from "../services/lead.service.js"

export const listStages = asyncHandler(async (req, res) => {
  res.json(await leadService.listStages(req))
})

export const renameStage = asyncHandler(async (req, res) => {
  res.json(await leadService.renameStage(req, req.params.id, req.body))
})

export const createStage = asyncHandler(async (req, res) => {
  res.status(201).json(await leadService.createStage(req, req.body))
})

export const deleteStage = asyncHandler(async (req, res) => {
  res.json(await leadService.deleteStage(req, req.params.id))
})

export const meta = asyncHandler(async (_req, res) => {
  res.json(leadService.leadMeta())
})

export const listAssignees = asyncHandler(async (req, res) => {
  res.json(await leadService.listAssignees(req))
})

export const listBoard = asyncHandler(async (req, res) => {
  res.json(await leadService.listBoard(req, req.query))
})

export const listLeads = asyncHandler(async (req, res) => {
  res.json(await leadService.listLeads(req, req.query))
})

export const getLead = asyncHandler(async (req, res) => {
  res.json(await leadService.getLead(req, req.params.id))
})

export const createLead = asyncHandler(async (req, res) => {
  res.status(201).json(await leadService.createLead(req, req.body))
})

export const updateLead = asyncHandler(async (req, res) => {
  res.json(await leadService.updateLead(req, req.params.id, req.body))
})

export const moveLead = asyncHandler(async (req, res) => {
  res.json(await leadService.moveLead(req, req.params.id, req.body))
})

export const assignLeadToMe = asyncHandler(async (req, res) => {
  res.json(await leadService.assignLeadToMe(req, req.params.id))
})

export const addComment = asyncHandler(async (req, res) => {
  res.json(await leadService.addComment(req, req.params.id, req.body.text))
})

export const addFollowUp = asyncHandler(async (req, res) => {
  res.status(201).json(await leadService.addFollowUp(req, req.params.id, req.body))
})

export const cancelFollowUp = asyncHandler(async (req, res) => {
  res.json(await leadService.cancelFollowUp(req, req.params.id, req.params.followUpId))
})

export const deleteLead = asyncHandler(async (req, res) => {
  res.json(await leadService.deleteLead(req, req.params.id))
})
